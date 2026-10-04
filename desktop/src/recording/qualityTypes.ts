import type { HandProfile } from "../tracking/handProfile";
import type { HandLandmark } from "../tracking/types";

export type QualityKind = "selfie" | "take";

export interface QualityItem {
  id: string;
  kind: QualityKind;
  createdAt: string;
  label: string;
  files: {
    image?: string;
    video?: string;
    motion?: string;
    meta?: string;
  };
  durationMs?: number;
  motionSource?: "live" | "post";
  frameCount?: number;
  mimeType?: string;
  presetId?: string;
  handProfile?: HandProfile | null;
}

export interface QualityCatalog {
  version: 1;
  items: QualityItem[];
}

export interface HandsUpMeta {
  kind: "selfie";
  capturedAt: string;
  pose: "hands-up-spread";
  profile: HandProfile;
  hands: HandLandmark[][];
}

export function emptyCatalog(): QualityCatalog {
  return { version: 1, items: [] };
}

export function upsertCatalogItem(catalog: QualityCatalog, item: QualityItem): QualityCatalog {
  const items = catalog.items.filter((existing) => existing.id !== item.id);
  items.unshift(item);
  return { version: 1, items };
}
