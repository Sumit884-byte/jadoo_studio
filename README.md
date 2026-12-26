# Conjure

Desktop app for tech reviewers, YouTubers, and app/game developers who need to show a phone, an app, or an unreleased device in someone’s hand **without owning the hardware**. Camera frames and hand landmarks stay **on this machine** unless you paste a remote vision URL.

[Watch the 84-second demo](https://youtu.be/YuDAXME-a3M)

## Status

MVP in progress. The studio tracks a C-grip, places a generic 6.1″ phone in the thenar web, and can paint an iPhone-like lock screen onto a real phone you are already holding. Front fingers (thumb and pinky) are cropped with a local RMBG-1.4 matte, with MediaPipe as the fallback. Recording saves the clean camera first and adds the phone afterward.

The phone is lit from the camera frame (level, colour, direction, reflections) and given the camera’s grain, softness and black level.

Export writes a 1080p or vertical 9:16 MP4 of a take with the phone in it, up to 20 seconds. It has no sound yet. Not production-ready.

## Target users

- Tech reviewers and YouTubers
- App and game developers doing demo and social clips
- Creators who need a generic device frame in hand

## What the app does

Onboarding: preset → camera → 5-second two-hand selfie (fingers spread) → grip calibration → studio. Skip the selfie and the phone uses a typical adult palm (84% of palm width for a 6.1″ phone).

Studio:

- **Virtual phone** — a generic 6.1″ chassis in an empty C-grip
- **iPhone screen on my phone** — lock-screen glass only, sized to the phone in your hand
- **Vision crop** — empty URL uses the local RMBG service; a remote URL sends JPEG frames off-device and the sidebar says so
- **Record** writes the raw camera plus motion. **Add phone** composites the phone onto that take. Download raw is the camera file only
- Hands-up stills and raw takes are saved under `benchmarks/captures/` for local quality checks (those binaries are gitignored)

Presets: Reviewer, App demo, Social clip. Performance: Quality / Balanced / Low-end. Settings live in the UI (`localStorage`), not in a config file.

## Quick start

On Windows, Linux or macOS, with [Python 3.10–3.13](https://www.python.org/downloads/) and [Node.js](https://nodejs.org/) installed:

```bash
python run.py
```

It installs what it needs, downloads the models (about 470MB, first run only) and opens Conjure in your browser. Use Chrome or Edge: exporting video needs their built-in encoder. On some systems the command is `python3` or `py`.

### Describe the look (optional, uses the internet)

In Replace device, **Describe the look** lets you type "warm evening light, softer reflections". One frame of the finished swap and your words go to [NVIDIA Nemotron 3.5 Super VL](https://tokenfactory.nebius.com/models/catalog/image2text/nvidia%2FNemotron-3.5-Super-VL) on Nebius Token Factory. It looks at how the new phone sits in the room, sets the Match the room sliders and says why.

It is hidden until you start Conjure with a [Nebius API key](https://tokenfactory.nebius.com/):

```bash
NEBIUS_API_KEY=your-key python run.py
```

In Windows PowerShell: `$env:NEBIUS_API_KEY="your-key"; python run.py`. The key stays in the local service and never reaches the browser. `NEBIUS_MODEL` picks another model that reads images. Code: `vision/look.py`.

### Working on the code

Studio (Vite, usually http://localhost:1420/):

```bash
cd desktop
npm install
npm test
npm run dev
```

Tauri shell:

```bash
cd desktop
npm run tauri dev
```

Finger crop (local RMBG-1.4, CPU, port 8787). Leave **Vision crop** empty so the studio proxies to this process. MediaPipe covers the crop if the service is down.

```bash
cd vision
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python download_model.py
.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8787
```

**Find corners for me** in Replace device needs two more models (197MB, Apache-2.0, no GPU): run `download_model.py --device`. Without them you mark the corners by hand.

The ONNX file is about 176MB and is gitignored. The official graph expects a 1024×1024 input.

Optional Render deploy of that same image: `render.yaml` plus `vision/Dockerfile`. Use a Standard instance — Starter runs out of memory on this model. Do not point the studio at that host unless you want frames to leave the machine.

## Offline and privacy

After the model files are present, capture and compositing run locally. Shipped with the desktop app: MediaPipe hand landmarker and the selfie-multiclass segmenter. Downloaded on first vision setup: `vision/models/rmbg14.onnx`.

Camera, landmarks, selfies, and takes are not uploaded by default. A non-empty **Vision crop** URL is the opt-in that sends frames to that host. The look assistant sends one frame to Nebius each time you press its button. By default Nebius keeps inputs to speed up its service and does not train on them; you can turn on Zero Data Retention in your Nebius account.

## License

Conjure's own code is [MIT](LICENSE). The models are not covered by it:

- **RMBG-1.4** (finger crop) is free for **non-commercial use only**; commercial use needs a licence from BRIA AI. It is downloaded, not included here.
- MediaPipe files in `desktop/public/`, D-FINE, SAM 2.1 and Depth Anything V2 Small are Apache-2.0.

## Legal and safety

**Trademarks and device designs.** Real-world phone designs (Apple, Samsung, etc.) can implicate trademark, trade dress, and design rights. Conjure ships **generic** device chrome by default. Branded skins are user-supplied; you are responsible for rights to use them.

**Camera and biometrics.** The camera is used for hand tracking and compositing. We do not send raw camera frames to our servers. Treat exported videos like any other recording: respect consent, workplace policies, and local law.

**Unreleased hardware.** Showing concept or unreleased devices in marketing can have legal and contractual implications with OEMs and platforms. Generic frames plus your own screen content is the supported default.

## Repository layout

```
desktop/          Tauri + React studio
vision/           RMBG-1.4 FastAPI service (local and Render)
render.yaml       Optional Render service definition
docs/             Product bar and longer-term architecture
benchmarks/       Quality captures (binaries gitignored) and manifest
```

`docs/ARCHITECTURE.md` is the long-term target. The running app is the CSS-free Three.js phone in `desktop/` plus the vision service above.

## Still stubbed

- Phone model library / marketplace
- Plugin system for custom screen-content sources
- Motion export to Unreal / Blender
- Transparent export (WebM / PNG sequence) and sound in exports
- Optional paid tier: 4K, higher-quality render, no watermark

See `desktop/src/stubs/` for the TypeScript contracts.

## Distribution (roadmap)

| Platform | Format | Priority |
|----------|--------|----------|
| Linux | `.deb`, AppImage | **First** |
| Windows | NSIS / MSI | Next |
| macOS | `.dmg` | Next |
| Web | Install-free PWA (optional) | Later |

```bash
cd desktop
npm run tauri build
```
