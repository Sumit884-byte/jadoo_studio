use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingJournalEntry {
    pub session_id: String,
    pub status: String,
    pub started_at: String,
    pub updated_at: String,
    pub preset_id: String,
    pub partial_path: String,
    pub frames_written: u64,
}

fn captures_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(cwd) = std::env::current_dir() {
        for dir in cwd.ancestors() {
            if dir.join("llm.txt").exists() || dir.join("benchmarks").exists() {
                let dest = dir.join("benchmarks").join("captures");
                fs::create_dir_all(dest.join("selfies")).map_err(|e| e.to_string())?;
                fs::create_dir_all(dest.join("takes")).map_err(|e| e.to_string())?;
                return Ok(dest);
            }
        }
    }
    let dest = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("quality-captures");
    fs::create_dir_all(dest.join("selfies")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dest.join("takes")).map_err(|e| e.to_string())?;
    Ok(dest)
}

fn safe_capture_path(root: &PathBuf, relative_path: &str) -> Result<PathBuf, String> {
    if relative_path.contains("..") || relative_path.contains('\\') {
        return Err("Unsafe capture path".into());
    }
    let allowed = relative_path == "catalog.json"
        || relative_path.starts_with("selfies/")
        || relative_path.starts_with("takes/");
    if !allowed {
        return Err("Unsafe capture path".into());
    }
    Ok(root.join(relative_path))
}

#[tauri::command]
fn save_quality_file(
    app: tauri::AppHandle,
    relative_path: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let root = captures_dir(&app)?;
    let path = safe_capture_path(&root, &relative_path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, data).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_quality_file(app: tauri::AppHandle, relative_path: String) -> Result<Vec<u8>, String> {
    let root = captures_dir(&app)?;
    let path = safe_capture_path(&root, &relative_path)?;
    fs::read(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_quality_catalog(app: tauri::AppHandle) -> Result<String, String> {
    let root = captures_dir(&app)?;
    let path = root.join("catalog.json");
    if !path.exists() {
        return Ok("{\"version\":1,\"items\":[]}".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

fn recovery_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("recovery");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
fn persist_journal_entry(app: tauri::AppHandle, entry: RecordingJournalEntry) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    let path = dir.join(format!("{}.json", entry.session_id));
    let json = serde_json::to_string_pretty(&entry).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_recovery_entries(app: tauri::AppHandle) -> Result<Vec<RecordingJournalEntry>, String> {
    let dir = recovery_dir(&app)?;
    let mut entries = Vec::new();
    for item in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        if item.path().extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let raw = fs::read_to_string(item.path()).map_err(|e| e.to_string())?;
        if let Ok(entry) = serde_json::from_str::<RecordingJournalEntry>(&raw) {
            entries.push(entry);
        }
    }
    Ok(entries)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // The window is built here, not from the config alone: without a download handler
            // the web view silently drops every "Save video" and "Download raw".
            let config = app.config().app.windows[0].clone();
            tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_download(|_, _| true)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            persist_journal_entry,
            list_recovery_entries,
            save_quality_file,
            read_quality_file,
            read_quality_catalog
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
