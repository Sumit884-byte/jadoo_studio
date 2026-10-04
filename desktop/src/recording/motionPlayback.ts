import type { PhoneAnchor } from "../tracking/phoneAnchor";
import type { HandLandmark, HandSide, HandTrackingResult } from "../tracking/types";
import type { MotionSample } from "./takeTypes";

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let delta = b - a;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

function lerpAnchor(a: PhoneAnchor, b: PhoneAnchor, t: number): PhoneAnchor {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    scale: lerp(a.scale, b.scale, t),
    rotationRad: lerpAngle(a.rotationRad, b.rotationRad, t),
    pitchRad: lerp(a.pitchRad, b.pitchRad, t),
    rollRad: lerp(a.rollRad, b.rollRad, t),
  };
}

function lerpLandmarks(a: HandLandmark[], b: HandLandmark[], t: number): HandLandmark[] {
  const n = Math.min(a.length, b.length);
  return Array.from({ length: n }, (_, i) => ({
    x: lerp(a[i].x, b[i].x, t),
    y: lerp(a[i].y, b[i].y, t),
    z: lerp(a[i].z, b[i].z, t),
  }));
}

function lerpOptionalLandmarks(
  a: HandLandmark[] | null | undefined,
  b: HandLandmark[] | null | undefined,
  t: number,
): HandLandmark[] | null {
  if (a && b) return lerpLandmarks(a, b, t);
  return a ?? b ?? null;
}

function lerpWorldHands(
  a: HandLandmark[][] | undefined,
  b: HandLandmark[][] | undefined,
  t: number,
): HandLandmark[][] {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length === right.length) {
    return left.map((hand, i) => lerpLandmarks(hand, right[i] ?? hand, t));
  }
  return left.length >= right.length ? left : right;
}

function pickHandedness(a?: HandSide | null, b?: HandSide | null): HandSide | null {
  return a ?? b ?? null;
}

/** Interpolate recorded samples at a playhead time. */
export function trackingAt(samples: MotionSample[], timeMs: number): HandTrackingResult | null {
  if (samples.length === 0) return null;
  if (timeMs <= samples[0].timeMs) return toResult(samples[0]);
  const last = samples[samples.length - 1];
  if (timeMs >= last.timeMs) return toResult(last);
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].timeMs < timeMs) lo = mid + 1;
    else hi = mid;
  }
  const next = samples[lo];
  const prev = samples[Math.max(0, lo - 1)];
  const span = next.timeMs - prev.timeMs;
  const t = span > 1e-4 ? (timeMs - prev.timeMs) / span : 0;
  return mixSamples(prev, next, t);
}

function mixSamples(prev: MotionSample, next: MotionSample, t: number): HandTrackingResult {
  const phoneAnchor =
    prev.phoneAnchor && next.phoneAnchor
      ? lerpAnchor(prev.phoneAnchor, next.phoneAnchor, t)
      : (prev.phoneAnchor ?? next.phoneAnchor);
  const landmarks = lerpOptionalLandmarks(prev.landmarks, next.landmarks, t);
  const hands =
    prev.hands.length === next.hands.length
      ? prev.hands.map((hand, i) => lerpLandmarks(hand, next.hands[i] ?? hand, t))
      : prev.hands.length >= next.hands.length
        ? prev.hands
        : next.hands;
  return {
    timestampMs: lerp(prev.timeMs, next.timeMs, t),
    landmarks,
    hands,
    worldLandmarks: lerpOptionalLandmarks(prev.worldLandmarks, next.worldLandmarks, t),
    worldHands: lerpWorldHands(prev.worldHands, next.worldHands, t),
    handedness: pickHandedness(prev.handedness, next.handedness),
    confidence: lerp(prev.confidence, next.confidence, t),
    phoneAnchor,
  };
}

function toResult(sample: MotionSample): HandTrackingResult {
  return {
    timestampMs: sample.timeMs,
    landmarks: sample.landmarks,
    hands: sample.hands,
    worldLandmarks: sample.worldLandmarks ?? null,
    worldHands: sample.worldHands ?? [],
    handedness: sample.handedness ?? null,
    confidence: sample.confidence,
    phoneAnchor: sample.phoneAnchor,
  };
}
