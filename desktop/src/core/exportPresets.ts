export type ExportPresetId =
  | "mp4_1080p"
  | "mp4_vertical_9_16"
  | "webm_transparent"
  | "png_sequence_transparent";

export interface ExportPreset {
  id: ExportPresetId;
  label: string;
  description: string;
  container: "mp4" | "webm" | "png_sequence";
  width?: number;
  height?: number;
  alpha: boolean;
  /** False while the format is still planned. */
  available: boolean;
}

export const EXPORT_PRESETS: Record<ExportPresetId, ExportPreset> = {
  mp4_1080p: {
    id: "mp4_1080p",
    label: "1080p MP4",
    description: "H.264 for YouTube and editors",
    container: "mp4",
    width: 1920,
    height: 1080,
    alpha: false,
    available: true,
  },
  mp4_vertical_9_16: {
    id: "mp4_vertical_9_16",
    label: "Vertical 9:16 MP4",
    description: "Reels, Shorts, TikTok",
    container: "mp4",
    width: 1080,
    height: 1920,
    alpha: false,
    available: true,
  },
  webm_transparent: {
    id: "webm_transparent",
    label: "Transparent WebM",
    description: "VP9 with alpha for Resolve / Premiere",
    container: "webm",
    alpha: true,
    available: false,
  },
  png_sequence_transparent: {
    id: "png_sequence_transparent",
    label: "PNG sequence",
    description: "Transparent frames for pro timelines",
    container: "png_sequence",
    alpha: true,
    available: false,
  },
};

export function listExportPresets(): ExportPreset[] {
  return Object.values(EXPORT_PRESETS);
}

/** For a format menu: planned formats stay visible but cannot be picked. */
export function exportOptions(): { id: ExportPresetId; label: string; disabled: boolean }[] {
  return listExportPresets().map((p) => ({
    id: p.id,
    label: p.available ? p.label : `${p.label} (not available yet)`,
    disabled: !p.available,
  }));
}
