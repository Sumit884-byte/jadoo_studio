# Quality captures

On-device archive of **hands-up selfies** and **raw camera takes**. Used to check phone scale, finger crop, and post composite without shooting again.

```
benchmarks/captures/
  catalog.json
  selfies/  *-hands-up.jpg + *-hands-up.json
  takes/    *-raw.webm + *-motion.json
```

Binaries stay local (gitignored). The app writes here from Vite (`/__conjure/captures`) or Tauri (`save_quality_file`).
