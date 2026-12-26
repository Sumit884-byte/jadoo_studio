import type { HandProfile } from "../tracking/handProfile";
import { parseVisionEndpoint } from "../tracking/visionEndpoint";
import type { PerformanceModeId } from "./performance";
import type { ProductPresetId } from "./presets";
import { readRenamed } from "./renamedStorage";

const STORAGE_KEY = "conjure.settings.v1";
const OLD_STORAGE_KEY = "jadoo.studio.settings.v1";

/** Virtual 6.1″ mesh, or an iPhone-like screen on a real phone you hold. */
export type PhoneOverlayMode = "virtual" | "onDevice";

export interface AppSettings {
  onboardingComplete: boolean;
  presetId: ProductPresetId;
  performanceModeId: PerformanceModeId;
  handCalibrationDone: boolean;
  handProfile: HandProfile | null;
  overlayMode: PhoneOverlayMode;
  /** Empty = local vision service via Vite proxy. Set a Render URL only if you accept sending frames. */
  visionEndpoint: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  onboardingComplete: false,
  presetId: "reviewer",
  performanceModeId: "balanced",
  handCalibrationDone: false,
  handProfile: null,
  overlayMode: "virtual",
  visionEndpoint: "",
};

export function parseOverlayMode(value: unknown): PhoneOverlayMode {
  return value === "onDevice" ? "onDevice" : "virtual";
}

export function loadSettings(): AppSettings {
  try {
    const raw = readRenamed(STORAGE_KEY, OLD_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      overlayMode: parseOverlayMode(parsed.overlayMode),
      visionEndpoint: parseVisionEndpoint(parsed.visionEndpoint),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
