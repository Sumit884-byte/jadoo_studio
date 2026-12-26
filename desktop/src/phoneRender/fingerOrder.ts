import { gaussian } from "../export/smoothPath";
import { FRONT_FINGERS, shouldDrawFrontFinger, type FrontFingerSpec } from "../tracking/frontFingers";
import type { PhoneAnchor } from "../tracking/phoneAnchor";
import { phoneDisplayRect } from "../tracking/phoneBounds";
import type { HandLandmark } from "../tracking/types";

/** Index, middle and ring: they reach the front only when depth clearly says so. */
export const DEPTH_FINGERS: FrontFingerSpec[] = [
  { joints: [6, 7, 8], radii: [0.12, 0.108, 0.096] },
  { joints: [10, 11, 12], radii: [0.12, 0.108, 0.096] },
  { joints: [14, 15, 16], radii: [0.116, 0.104, 0.092] },
];

export const ALL_FINGERS = [...FRONT_FINGERS, ...DEPTH_FINGERS];

const PALM = [0, 5, 9, 13, 17];
const COMES_FRONT = 0.1;
const STAYS_FRONT = 0.05;
/** Depth of one frame is noisy, a grip is not: judge fingers over this many seconds. */
const DEPTH_S = 0.2;
const RULE_S = 0.08;
const FADE_S = 0.04;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/** How much nearer a finger's end is than the palm, as a share of the palm's own nearness. */
export function nearerThanPalm(
  spec: FrontFingerSpec,
  landmarks: HandLandmark[],
  depthAt: (lm: HandLandmark) => number,
): number {
  const palm = median(PALM.map((i) => depthAt(landmarks[i])));
  const [, dip, tip] = spec.joints;
  return (Math.min(depthAt(landmarks[dip]), depthAt(landmarks[tip])) - palm) / Math.max(palm, 0.05);
}

export interface FingerEvidence {
  /** Thumb and pinky: today's rule, yes or no. */
  rule: boolean[];
  /** Index, middle, ring: nearness from depth, or null without a depth model. */
  near: number[] | null;
}

export function fingerEvidence(
  landmarks: HandLandmark[],
  anchor: PhoneAnchor,
  aspect: number,
  depthAt: ((lm: HandLandmark) => number) | null,
): FingerEvidence {
  const rect = phoneDisplayRect(anchor);
  const zRef = (landmarks[0].z + landmarks[5].z + landmarks[9].z + landmarks[17].z) / 4;
  return {
    rule: FRONT_FINGERS.map((spec) => shouldDrawFrontFinger(landmarks, spec, rect, zRef, aspect)),
    near: depthAt ? DEPTH_FINGERS.map((spec) => nearerThanPalm(spec, landmarks, depthAt)) : null,
  };
}

/**
 * How far each finger is in front of the phone, 0..1, in ALL_FINGERS order. Looks at the frames on
 * both sides, so a finger neither flickers nor pops. Null frames have no phone.
 */
export function planFrontFingers(evidence: (FingerEvidence | null)[], fps: number): (number[] | null)[] {
  const out: (number[] | null)[] = evidence.map((e) => (e ? ALL_FINGERS.map(() => 0) : null));
  for (let start = 0; start < evidence.length; start += 1) {
    if (!evidence[start]) continue;
    let end = start;
    while (end < evidence.length && evidence[end]) end += 1;
    const grip = evidence.slice(start, end) as FingerEvidence[];
    ALL_FINGERS.forEach((_, f) => {
      const byDepth = f >= FRONT_FINGERS.length;
      const values = grip.map((e) => (byDepth ? (e.near?.[f - FRONT_FINGERS.length] ?? -1) : Number(e.rule[f])));
      const calm = gaussian(values, (byDepth ? DEPTH_S : RULE_S) * fps, "mirror");
      const [on, off] = byDepth ? [COMES_FRONT, STAYS_FRONT] : [0.5, 0.35];
      let front = calm[0] > (on + off) / 2;
      const states = calm.map((v) => {
        front = v > (front ? off : on);
        return Number(front);
      });
      gaussian(states, FADE_S * fps, "mirror").forEach((w, k) => {
        out[start + k]![f] = w < 0.02 ? 0 : Math.min(1, w);
      });
    });
    start = end;
  }
  return out;
}
