import { PHONE_WIDTH_MM, pointNearPhone, pointOnPhoneSide, type DisplayPhoneRect } from "./phoneBounds";
import type { HandLandmark } from "./types";

export interface FrontFingerSpec {
  joints: number[];
  /** Half-width at each joint, as a fraction of palm width. */
  radii: number[];
}

/** Distal three joints. Front overlay is thumb + pinky only — they wrap the bezels. */
export const FRONT_FINGERS: FrontFingerSpec[] = [
  { joints: [2, 3, 4], radii: [0.15, 0.132, 0.116] },
  { joints: [18, 19, 20], radii: [0.112, 0.1, 0.09] },
];

/** Typical adult palm (mm). Used so a cupped C-grip does not shrink the overlay. */
const TYPICAL_PALM_MM = 82;

function mirrorX(x: number): number {
  return 1 - x;
}

export function shouldDrawFrontFinger(
  landmarks: HandLandmark[],
  spec: FrontFingerSpec,
  phoneRect: DisplayPhoneRect,
  depthRef: number,
  /** Frame width / height: the phone's size is in frame widths, landmark y in frame heights. */
  aspect = 1,
): boolean {
  const rect = { ...phoneRect, cy: phoneRect.cy / aspect };
  let near = false;
  let onSide = false;
  let inFront = false;
  for (const idx of spec.joints) {
    const lm = landmarks[idx];
    const x = mirrorX(lm.x);
    if (pointOnPhoneSide(x, lm.y / aspect, rect)) onSide = true;
    if (pointNearPhone(x, lm.y / aspect, rect, 1.08)) near = true;
    if (lm.z < depthRef - 0.005) inFront = true;
  }
  return onSide || (near && inFront);
}

export function palmWidthPx(
  indexMcp: { x: number; y: number },
  pinkyMcp: { x: number; y: number },
): number {
  return Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
}

/**
 * Finger overlay scale. A live C-grip cups the MCPs, so palm width alone
 * draws a toy finger. Floor against the phone width we already placed.
 */
export function fingerSizeRef(palmPx: number, phoneWidthPx: number): number {
  const fromPhone = phoneWidthPx * (TYPICAL_PALM_MM / PHONE_WIDTH_MM);
  return Math.max(palmPx, fromPhone);
}
