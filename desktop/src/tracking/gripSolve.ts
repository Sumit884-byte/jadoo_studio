import { thumbBezelSign } from "./palmBasis";
import type { PhoneAnchor } from "./phoneAnchor";
import { PHONE_HEIGHT_RATIO } from "./phoneBounds";
import type { HandLandmark, HandSide } from "./types";

const THUMB_IP = 3;
const THUMB_TIP = 4;
const INDEX_PIP = 6;
const MIDDLE_PIP = 10;
const RING_PIP = 14;
const PINKY_TIP = 20;
const GRIP_ITERS = 6;
/** Keep the body in the thenar pocket; contacts only nudge the bezels. */
const SEED_WEIGHT = 0.58;

interface CamRect {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  rotationRad: number;
}

interface Contact {
  x: number;
  y: number;
  localX: number;
  localY: number;
  weight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toLocal(x: number, y: number, rect: CamRect): { x: number; y: number } {
  const dx = x - rect.cx;
  const dy = y - rect.cy;
  const cos = Math.cos(-rect.rotationRad);
  const sin = Math.sin(-rect.rotationRad);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

function centerFromContact(
  worldX: number,
  worldY: number,
  localX: number,
  localY: number,
  rotationRad: number,
): { x: number; y: number } {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  return {
    x: worldX - localX * cos + localY * sin,
    y: worldY - localX * sin - localY * cos,
  };
}

function toRect(anchor: PhoneAnchor): CamRect {
  const halfW = anchor.scale / 2;
  return {
    cx: anchor.x,
    cy: anchor.y,
    halfW,
    halfH: (anchor.scale * PHONE_HEIGHT_RATIO) / 2,
    rotationRad: anchor.rotationRad,
  };
}

function contactTargets(
  landmarks: HandLandmark[],
  rect: CamRect,
  thumbSign: 1 | -1,
): Contact[] {
  const thumbTip = landmarks[THUMB_TIP];
  const thumbIp = landmarks[THUMB_IP];
  const indexPip = landmarks[INDEX_PIP];
  const middlePip = landmarks[MIDDLE_PIP];
  const ringPip = landmarks[RING_PIP];
  const pinky = landmarks[PINKY_TIP];
  const bezel = rect.halfW;
  const fingerBezel = -thumbSign * bezel;
  const thumbBezel = thumbSign * bezel;
  const midBand = rect.halfH * 0.42;

  const tipLocal = toLocal(thumbTip.x, thumbTip.y, rect);
  const ipLocal = toLocal(thumbIp.x, thumbIp.y, rect);
  const indexLocal = toLocal(indexPip.x, indexPip.y, rect);
  const middleLocal = toLocal(middlePip.x, middlePip.y, rect);
  const ringLocal = toLocal(ringPip.x, ringPip.y, rect);
  const pinkyLocal = toLocal(pinky.x, pinky.y, rect);

  return [
    {
      x: thumbIp.x,
      y: thumbIp.y,
      localX: thumbBezel,
      localY: clamp(ipLocal.y, -midBand, midBand),
      weight: 0.16,
    },
    {
      x: thumbTip.x,
      y: thumbTip.y,
      localX: thumbBezel,
      localY: clamp(tipLocal.y, -rect.halfH * 0.28, rect.halfH * 0.55),
      weight: 0.08,
    },
    {
      x: indexPip.x,
      y: indexPip.y,
      localX: fingerBezel,
      localY: clamp(indexLocal.y, -rect.halfH * 0.38, rect.halfH * 0.18),
      weight: 0.1,
    },
    {
      x: middlePip.x,
      y: middlePip.y,
      localX: fingerBezel,
      localY: clamp(middleLocal.y, -rect.halfH * 0.28, rect.halfH * 0.28),
      weight: 0.06,
    },
    {
      x: ringPip.x,
      y: ringPip.y,
      localX: fingerBezel,
      localY: clamp(ringLocal.y, -rect.halfH * 0.12, rect.halfH * 0.45),
      weight: 0.06,
    },
    {
      x: pinky.x,
      y: pinky.y,
      localX: fingerBezel,
      localY: clamp(pinkyLocal.y, rect.halfH * 0.2, rect.halfH * 0.78),
      weight: 0.04,
    },
  ];
}

/**
 * Nudge pose so the thenar web keeps the body and the bezels meet the grip
 * (thumb IP, finger PIPs, pinky). Fingertips must not drag the phone onto
 * the fingers.
 */
export function refineGripPose(
  landmarks: HandLandmark[],
  seed: PhoneAnchor,
  handedness?: HandSide | null,
): PhoneAnchor {
  const thumb = landmarks[THUMB_TIP];
  const pinky = landmarks[PINKY_TIP];
  if (!thumb || !pinky) return seed;

  let pose: PhoneAnchor = { ...seed };
  const scaleMin = seed.scale * 0.85;
  const scaleMax = seed.scale * 1.15;
  const thumbSign = thumbBezelSign(landmarks, handedness);

  for (let i = 0; i < GRIP_ITERS; i += 1) {
    const indexPip = landmarks[INDEX_PIP];
    const acrossX = thumb.x - (indexPip?.x ?? pinky.x);
    const acrossY = thumb.y - (indexPip?.y ?? pinky.y);
    let longX = -acrossY;
    let longY = acrossX;
    const seedAxisX = Math.sin(seed.rotationRad);
    const seedAxisY = -Math.cos(seed.rotationRad);
    if (longX * seedAxisX + longY * seedAxisY < 0) {
      longX = acrossY;
      longY = -acrossX;
    }
    const contactRot = Math.atan2(longX, -longY);
    pose.rotationRad = seed.rotationRad * 0.82 + contactRot * 0.18;
    pose.scale = clamp(pose.scale, scaleMin, scaleMax);

    const rect = toRect(pose);
    const contacts = contactTargets(landmarks, rect, thumbSign);
    let cx = seed.x * SEED_WEIGHT;
    let cy = seed.y * SEED_WEIGHT;
    let weight = SEED_WEIGHT;
    for (const contact of contacts) {
      const center = centerFromContact(
        contact.x,
        contact.y,
        contact.localX,
        contact.localY,
        pose.rotationRad,
      );
      cx += center.x * contact.weight;
      cy += center.y * contact.weight;
      weight += contact.weight;
    }
    pose.x = cx / weight;
    pose.y = cy / weight;
  }

  return pose;
}

export function gripContactError(landmarks: HandLandmark[], pose: PhoneAnchor): number {
  const rect = toRect(pose);
  const sign = thumbBezelSign(landmarks, null);
  const contacts = contactTargets(landmarks, rect, sign);
  let err = 0;
  for (const contact of contacts) {
    const local = toLocal(contact.x, contact.y, rect);
    err += Math.hypot(local.x - contact.localX, local.y - contact.localY);
  }
  return err / contacts.length;
}
