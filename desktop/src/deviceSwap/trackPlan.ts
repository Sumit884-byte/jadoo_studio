import { lerpQuad, type Quad } from "./geometry";

export interface TrackedFrame {
  quad: Quad;
  confidence: number;
}

/** Between two marked frames, trust each track near its own mark and hand over smoothly. */
export function blendTracks(forward: TrackedFrame, backward: TrackedFrame, t: number): TrackedFrame {
  const a = (1 - t) * Math.max(0.05, forward.confidence);
  const b = t * Math.max(0.05, backward.confidence);
  const k = a + b > 0 ? b / (a + b) : t;
  return { quad: lerpQuad(forward.quad, backward.quad, k), confidence: Math.max(forward.confidence, backward.confidence) };
}

/** Longest run of frames where the device was lost, for telling the user where to add a mark. */
export function weakestSpot(track: TrackedFrame[], threshold = 0.45): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  let start = -1;
  for (let i = 0; i <= track.length; i += 1) {
    const weak = i < track.length && track[i].confidence < threshold;
    if (weak && start < 0) start = i;
    if (!weak && start >= 0) {
      if (i - start >= 3 && (!best || i - start > best.end - best.start)) best = { start, end: i };
      start = -1;
    }
  }
  return best;
}

const COMMON = [24, 25, 30, 50, 60];

export function fpsFromTimes(times: number[]): number {
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0.004).sort((a, b) => a - b);
  if (gaps.length < 4) return 30;
  const fps = 1 / gaps[gaps.length >> 1];
  const near = COMMON.find((c) => Math.abs(c - fps) / c < 0.06);
  return near ?? Math.min(60, Math.max(12, Math.round(fps)));
}
