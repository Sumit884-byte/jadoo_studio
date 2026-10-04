export type PerformanceModeId = "quality" | "balanced" | "low_end";

export interface PerformanceMode {
  id: PerformanceModeId;
  label: string;
  description: string;
  trackingFpsCap: number;
  renderScale: number;
  smoothingMultiplier: number;
}

export const PERFORMANCE_MODES: Record<PerformanceModeId, PerformanceMode> = {
  quality: {
    id: "quality",
    label: "Quality",
    description: "Best tracking and render; needs a decent GPU or recent CPU",
    trackingFpsCap: 60,
    renderScale: 1,
    smoothingMultiplier: 1,
  },
  balanced: {
    id: "balanced",
    label: "Balanced",
    description: "Default for most laptops",
    trackingFpsCap: 30,
    renderScale: 0.85,
    smoothingMultiplier: 0.85,
  },
  low_end: {
    id: "low_end",
    label: "Low-end",
    description: "CPU-only or older hardware",
    trackingFpsCap: 24,
    renderScale: 0.7,
    smoothingMultiplier: 0.6,
  },
};

export function listPerformanceModes(): PerformanceMode[] {
  return Object.values(PERFORMANCE_MODES);
}
