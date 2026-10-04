# Jadoo Studio

Desktop app for tech reviewers, YouTubers, and app/game developers who need to show a phone, an app, or an unreleased device in someone’s hand **without owning the hardware**. All capture and processing runs **on your machine**; no video is uploaded by default.

## Status

Early MVP scaffold: Tauri + React shell, product presets, onboarding flow, crash-safe recording interfaces, and extension stubs (phone library, plugins, motion export, licensing). Hand tracking and export pipelines are wired as pluggable modules—not production-ready yet.

## Target users

- Tech reviewers and YouTubers
- App and game developers doing demo and social clips
- Creators who need generic or custom device frames in hand

## Distribution (roadmap)

| Platform | Format | Priority |
|----------|--------|----------|
| Linux | `.deb`, AppImage | **First** |
| Windows | NSIS / MSI | Next |
| macOS | `.dmg` | Next |
| Web | Install-free PWA (optional) | Later |

First-run goal: **under 60 seconds** — camera permission, quick hand calibration, demo phone on hand.

## Quick start (developers)

```bash
cd desktop
npm install
npm run tauri dev
```

Build Linux packages:

```bash
cd desktop
npm run tauri build
```

## Product UX (built into the app)

- **No config files** for normal use — settings live in the UI
- **Presets:** Reviewer, App demo, Social clip (resolution, FPS, phone model, smoothing)
- **Performance modes:** Quality / Balanced / Low-end (CPU-only laptops)
- **Clear errors:** e.g. “Hand not visible”, “Camera in use by another app”
- **Undo/redo** in recorded-video edit mode (interface stubbed)
- **Export presets:** 1080p MP4, vertical 9:16, transparent WebM / PNG sequence

## Offline and privacy

- Works **offline** after install; model assets ship with the app (or download once, then cached locally).
- Camera and hand-related data stay **on-device**. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Legal and safety

**Trademarks and device designs.** Real-world phone designs (Apple, Samsung, etc.) can implicate trademark, trade dress, and design rights. Jadoo Studio ships **generic** device models by default. Branded or “leak-style” skins are **user-supplied**; you are responsible for rights to use them in your content.

**Camera and biometrics.** This product uses the camera for hand tracking and compositing. We do not send raw camera frames to our servers. Treat exported videos like any other recording: respect consent, workplace policies, and local law.

**Unreleased hardware.** Showing concept or unreleased devices in marketing can have legal and contractual implications with OEMs and platforms. Generic frames plus your own screen content is the supported default.

## Repository layout

```
desktop/          Tauri desktop app (Linux-first packaging)
docs/             Product and architecture notes
benchmarks/       Tracking regression video set (add clips here)
```

## Roadmap stubs (interfaces only)

- Phone model library / marketplace
- Plugin system for custom screen-content sources
- Motion export to Unreal / Blender
- Optional paid tier: 4K, higher-quality render, no watermark (free tier watermarked)

See `desktop/src/stubs/` for TypeScript contracts.

## Tests and benchmarks

```bash
cd desktop
npm test
```

Place short benchmark clips under `benchmarks/clips/` and list them in `benchmarks/manifest.json` for automated tracking regression runs (runner TBD).
