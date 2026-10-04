import type { PhoneAnchor } from "./phoneAnchor";
import { toMirroredPreviewAnchor } from "./phoneAnchor";
import type { HandLandmark } from "./types";

export const PHONE_HEIGHT_RATIO = 19.3 / 9;
/** Generic 6.1″ body: 71.6 mm wide, 7.8 mm thick. */
export const PHONE_WIDTH_MM = 71.6;
export const PHONE_THICKNESS_MM = 7.8;
export const PHONE_THICKNESS_RATIO = PHONE_THICKNESS_MM / PHONE_WIDTH_MM;

export interface DisplayPhoneRect {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  rotationRad: number;
}

export function phoneDisplayRect(anchor: PhoneAnchor): DisplayPhoneRect {
  const d = toMirroredPreviewAnchor(anchor);
  return {
    cx: d.x,
    cy: d.y,
    halfW: d.scale / 2,
    halfH: (d.scale * PHONE_HEIGHT_RATIO) / 2,
    rotationRad: d.rotationRad,
  };
}

function toLocal(x: number, y: number, rect: DisplayPhoneRect): { x: number; y: number } {
  const dx = x - rect.cx;
  const dy = y - rect.cy;
  const cos = Math.cos(-rect.rotationRad);
  const sin = Math.sin(-rect.rotationRad);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

export function pointNearPhone(x: number, y: number, rect: DisplayPhoneRect, margin = 1.35): boolean {
  const local = toLocal(x, y, rect);
  return Math.abs(local.x) <= rect.halfW * margin && Math.abs(local.y) <= rect.halfH * margin;
}

/** True when a point sits on the left or right bezel — where a grip wraps. */
export function pointOnPhoneSide(x: number, y: number, rect: DisplayPhoneRect): boolean {
  const local = toLocal(x, y, rect);
  const onHeight = Math.abs(local.y) <= rect.halfH * 1.12;
  const nearLeft = local.x < -rect.halfW * 0.55 && local.x > -rect.halfW * 1.7;
  const nearRight = local.x > rect.halfW * 0.55 && local.x < rect.halfW * 1.7;
  return onHeight && (nearLeft || nearRight);
}

export function segmentNearPhone(
  a: HandLandmark,
  b: HandLandmark,
  rect: DisplayPhoneRect,
  mirrorX: (x: number) => number,
): boolean {
  const midX = mirrorX((a.x + b.x) / 2);
  const midY = (a.y + b.y) / 2;
  return (
    pointNearPhone(midX, midY, rect) ||
    pointNearPhone(mirrorX(a.x), a.y, rect) ||
    pointNearPhone(mirrorX(b.x), b.y, rect)
  );
}
