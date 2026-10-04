export type ProductPresetId = "reviewer" | "app_demo" | "social_clip";

export interface ProductPreset {
  id: ProductPresetId;
  label: string;
  description: string;
  width: number;
  height: number;
  fps: number;
  phoneModelId: string;
  smoothingStrength: number; // 0–1
}

export const PRODUCT_PRESETS: Record<ProductPresetId, ProductPreset> = {
  reviewer: {
    id: "reviewer",
    label: "Reviewer",
    description: "16:9, 1080p30 — desk reviews and B-roll",
    width: 1920,
    height: 1080,
    fps: 30,
    phoneModelId: "generic-phone-6_7",
    smoothingStrength: 0.65,
  },
  app_demo: {
    id: "app_demo",
    label: "App demo",
    description: "1080p60 — crisp UI motion for product demos",
    width: 1920,
    height: 1080,
    fps: 60,
    phoneModelId: "generic-phone-6_1",
    smoothingStrength: 0.45,
  },
  social_clip: {
    id: "social_clip",
    label: "Social clip",
    description: "9:16, 1080p30 — Reels / Shorts / TikTok",
    width: 1080,
    height: 1920,
    fps: 30,
    phoneModelId: "generic-phone-6_7",
    smoothingStrength: 0.55,
  },
};

export function listPresets(): ProductPreset[] {
  return Object.values(PRODUCT_PRESETS);
}

export function getPreset(id: ProductPresetId): ProductPreset {
  return PRODUCT_PRESETS[id];
}
