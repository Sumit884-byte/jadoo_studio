import type { PhoneAnchor } from "./phoneAnchor";
import { PHONE_HEIGHT_RATIO } from "./phoneBounds";
import type { HandLandmark } from "./types";

/** Part of a video frame, in 0..1 on both axes. */
export interface FrameBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The hand and its phone with some air around them. The cutout model gets this instead of the
 * whole frame: asked about a whole room it also marks the wall between hand and face as person.
 */
export function handBox(landmarks: HandLandmark[], anchor: PhoneAnchor, aspect: number): FrameBox {
  const hw = anchor.scale / 2;
  const hh = hw * PHONE_HEIGHT_RATIO;
  const c = Math.abs(Math.cos(anchor.rotationRad));
  const s = Math.abs(Math.sin(anchor.rotationRad));
  const ex = hw * c + hh * s;
  const ey = (hw * s + hh * c) * aspect;
  const xs = [...landmarks.map((p) => p.x), anchor.x - ex, anchor.x + ex];
  const ys = [...landmarks.map((p) => p.y), anchor.y - ey, anchor.y + ey];
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const pad = 0.2 * Math.max(right - left, (bottom - top) / aspect);
  const x0 = Math.min(0.98, Math.max(0, left - pad));
  const y0 = Math.min(0.98, Math.max(0, top - pad * aspect));
  const x1 = Math.max(x0 + 0.02, Math.min(1, right + pad));
  const y1 = Math.max(y0 + 0.02, Math.min(1, bottom + pad * aspect));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
