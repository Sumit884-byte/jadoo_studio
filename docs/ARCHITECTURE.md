# Architecture

## Goals

- **Local-first:** camera → track → composite → encode on device
- **Packaged desktop** (Tauri) for one-click install; optional web build later with the same core TS modules
- **Pluggable** tracking, render, export, and content sources

## Layers

```
┌─────────────────────────────────────────────────────────┐
│  UI (React) — onboarding, presets, studio, export     │
├─────────────────────────────────────────────────────────┤
│  Core — presets, errors, performance, edit history      │
├─────────────────────────────────────────────────────────┤
│  Tracking adapter — HandTracker (MediaPipe / future)    │
│  Compositor — phone mesh + screen texture + smoothing   │
├─────────────────────────────────────────────────────────┤
│  Recording — crash-safe session journal (FS)            │
│  Export — ffmpeg / WebCodecs pipelines                  │
├─────────────────────────────────────────────────────────┤
│  Tauri (Rust) — paths, native dialogs, future GPU     │
└─────────────────────────────────────────────────────────┘
```

## On-device data

| Data | Storage | Leaves device? |
|------|---------|----------------|
| Camera frames | Memory / GPU only during capture | No |
| Hand landmarks | Memory; optional debug export | No (unless user exports motion) |
| Recordings | User-chosen directory + recovery journal | No |
| Settings | App data dir (Tauri FS) | No |
| License / tier | Local store; future online activation optional | Only if user activates paid tier |

## Crash-safe recording

1. Each recording session gets a UUID and a journal file under the app recovery directory.
2. Chunks (metadata + partial file paths) append atomically on a timer and on pause/stop.
3. On startup, `RecordingRecovery` scans incomplete journals and offers resume or discard.

## Performance modes

| Mode | Tracking FPS cap | Render resolution scale | Smoothing |
|------|------------------|-------------------------|-----------|
| Quality | Full | 1.0 | Strong temporal filter |
| Balanced | 30 | 0.85 | Medium |
| Low-end | 24 | 0.7 | Light; CPU-friendly path |

## Tracking quality bar

Automated tests use `benchmarks/manifest.json` clips. Metrics (future): landmark jitter, phone anchor drift, occlusion recovery time.

## Extension points (stubs)

- `PhoneModelLibrary` — load generic GLB/USDZ skins; user imports branded assets
- `ScreenContentPlugin` — image, video, live window, game capture
- `MotionExportTarget` — glTF animation, CSV, Unreal JSON
- `LicenseService` — free watermark vs paid export flags
