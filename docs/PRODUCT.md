# Product requirements (source of truth)

This document mirrors the agreed product bar for Jadoo Studio. Implementation lives in `desktop/`; gaps are tracked in README status.

## Users

Tech reviewers, YouTubers, app/game developers — show phone/app/unreleased device in hand without hardware.

## Distribution

- One-click install: AppImage / `.deb` (Linux first), then Windows / macOS; optional zero-install web later
- First-run onboarding &lt; 60s: camera, hand calibration, demo phone on hand
- Offline; all processing local

## UX

- UI-only settings (no config files for normal use)
- Presets: Reviewer, App demo, Social clip
- Actionable errors (hand not visible, camera busy)
- Undo/redo in recorded-video edit mode
- Export: 1080p MP4, 9:16 vertical, transparent WebM / PNG sequence

## Quality

- Crash-safe partial session recovery
- Performance modes: Quality / Balanced / Low-end
- Tracking: low light, fast motion, partial occlusion
- Automated tests + benchmark video set

## Future (stub interfaces)

- Phone model marketplace
- Screen-content plugins
- Motion export to Unreal / Blender
- Paid tier: 4K, better render, no watermark; free tier watermark

## Legal (also in root README)

- Generic models by default; branded models user-supplied
- On-device camera/hand data; clear privacy copy in onboarding
