import { invoke } from "@tauri-apps/api/core";
import { readRenamed } from "../core/renamedStorage";

export type RecordingSessionStatus = "recording" | "paused" | "completed" | "recoverable";

export interface RecordingJournalEntry {
  sessionId: string;
  status: RecordingSessionStatus;
  startedAt: string;
  updatedAt: string;
  presetId: string;
  partialPath: string;
  framesWritten: number;
}

const LOCAL_KEY = "conjure.recovery.journal";
const OLD_LOCAL_KEY = "jadoo.studio.recovery.journal";

export async function appendJournalEntry(entry: RecordingJournalEntry): Promise<void> {
  const list = loadLocalJournal();
  const idx = list.findIndex((e) => e.sessionId === entry.sessionId);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  try {
    await invoke("persist_journal_entry", { entry });
  } catch {
    /* desktop FS optional until Rust command ships */
  }
}

export function loadLocalJournal(): RecordingJournalEntry[] {
  try {
    const raw = readRenamed(LOCAL_KEY, OLD_LOCAL_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function listRecoverableSessions(): RecordingJournalEntry[] {
  return loadLocalJournal().filter((e) => e.status === "recoverable");
}

export function createSessionId(): string {
  return crypto.randomUUID();
}
