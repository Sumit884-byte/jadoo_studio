# Tracking benchmark set

Add short clips (3–15s) that stress:

- Low light
- Fast hand motion
- Partial finger occlusion
- Multiple hands (negative test — single phone anchor)

## Layout

```
benchmarks/
  manifest.json    # clip paths + expected metrics thresholds
  clips/           # git-lfs or local-only (do not commit large binaries without LFS)
  captures/        # local hands-up stills + raw takes (gitignored binaries)
```

## manifest.json schema

```json
{
  "version": 1,
  "clips": [
    {
      "id": "low_light_palm",
      "path": "clips/low_light_palm.mp4",
      "tags": ["low_light"],
      "maxAnchorDriftPx": 12
    }
  ]
}
```

CI runner (TODO): load clip → run `HandTracker` → assert drift/jitter under thresholds.
