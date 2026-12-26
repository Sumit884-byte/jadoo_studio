import { gaussian, median5 } from "../export/smoothPath";
import type { PhoneAnchor } from "../tracking/phoneAnchor";

export interface PathPose {
  anchor: PhoneAnchor;
  /** 0..1, eases the phone in and out where a grip starts or ends. */
  opacity: number;
}

/** Gaussian sigma in seconds. Position stays close to the hand; size and tilt are noisier and move slower. */
const POSITION_S = 0.04;
const TURN_S = 0.1;
const SIZE_S = 0.16;
/** Longer than this without a hand and it has left the picture; the phone must leave too. */
const MAX_GAP_S = 0.14;
/** A hand passing through a grip for less than this is not holding a phone. */
const MIN_HOLD_S = 0.25;
const FADE_FRAMES = 3;
/** Farther than this between two frames, in frame widths, is another hand. */
const MAX_JUMP = 0.2;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function nearestTurn(from: number, to: number): number {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function mixAnchors(a: PhoneAnchor, b: PhoneAnchor, t: number): PhoneAnchor {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    scale: lerp(a.scale, b.scale, t),
    rotationRad: lerp(a.rotationRad, nearestTurn(a.rotationRad, b.rotationRad), t),
    pitchRad: lerp(a.pitchRad, b.pitchRad, t),
    rollRad: lerp(a.rollRad, b.rollRad, t),
  };
}

/**
 * Turns one raw pose per frame into a steady path that does not trail behind the hand.
 * `raw` may include relaxed grips; `firm` marks the real ones. A phone stays through a relaxed
 * grip, from either side in time, but only where there is a firm one to start from.
 */
export function smoothPoses(
  raw: (PhoneAnchor | null)[],
  fps: number,
  firm: boolean[] = raw.map((a) => a !== null),
): (PathPose | null)[] {
  const out: (PathPose | null)[] = raw.map(() => null);
  const maxGap = Math.round(MAX_GAP_S * fps);
  const known = raw.flatMap((a, i) => (a ? [i] : []));
  const spans: number[][] = [];
  for (const i of known) {
    const span = spans[spans.length - 1];
    const prev = span?.[span.length - 1];
    const joined =
      prev !== undefined &&
      i - prev <= maxGap &&
      Math.hypot(raw[i]!.x - raw[prev]!.x, raw[i]!.y - raw[prev]!.y) <= MAX_JUMP * Math.sqrt(i - prev);
    if (joined) span.push(i);
    else spans.push([i]);
  }
  for (const span of spans) {
    const start = span[0];
    const end = span[span.length - 1];
    if (span.filter((i) => firm[i]).length < Math.min(raw.length, Math.round(MIN_HOLD_S * fps))) continue;
    const poses: PhoneAnchor[] = [];
    let next = 0;
    for (let i = start; i <= end; i += 1) {
      while (span[next] < i) next += 1;
      const b = span[next];
      const pose = b === i ? raw[i]! : mixAnchors(raw[span[next - 1]]!, raw[b]!, (i - span[next - 1]) / (b - span[next - 1]));
      const last = poses[poses.length - 1];
      poses.push(last ? { ...pose, rotationRad: nearestTurn(last.rotationRad, pose.rotationRad) } : pose);
    }
    const smooth = (key: keyof PhoneAnchor, seconds: number) => gaussian(median5(poses.map((p) => p[key])), seconds * fps);
    const x = smooth("x", POSITION_S);
    const y = smooth("y", POSITION_S);
    const rotationRad = smooth("rotationRad", TURN_S);
    const pitchRad = smooth("pitchRad", SIZE_S);
    const rollRad = smooth("rollRad", SIZE_S);
    const scale = smooth("scale", SIZE_S);
    for (let k = 0; k < poses.length; k += 1) {
      // No fade where the recording itself starts or ends mid-grip.
      const fadeIn = start === 0 ? 1 : (k + 1) / (FADE_FRAMES + 1);
      const fadeOut = end === raw.length - 1 ? 1 : (poses.length - k) / (FADE_FRAMES + 1);
      out[start + k] = {
        anchor: { x: x[k], y: y[k], rotationRad: rotationRad[k], pitchRad: pitchRad[k], rollRad: rollRad[k], scale: scale[k] },
        opacity: Math.min(1, fadeIn, fadeOut),
      };
    }
  }
  return out;
}

/** Poses across the time the shutter was open, so a fast phone blurs like the hand holding it. */
export function shutterPoses(path: (PathPose | null)[], index: number, width: number): PhoneAnchor[] {
  const now = path[index]!.anchor;
  const before = path[index - 1]?.anchor ?? now;
  const after = path[index + 1]?.anchor ?? now;
  const travel = Math.hypot(after.x - before.x, after.y - before.y) * width * 0.25;
  const count = Math.min(7, Math.max(1, Math.ceil(travel / 2)));
  if (count === 1) return [now];
  return Array.from({ length: count }, (_, k) => {
    // Half the frame time, centred on the frame.
    const t = (k / (count - 1) - 0.5) * 0.5;
    return t < 0 ? mixAnchors(now, before, -t) : mixAnchors(now, after, t);
  });
}
