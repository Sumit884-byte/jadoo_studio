import type { HandSide, HandLandmark } from "./types";

const WRIST = 0;
const THUMB_CMC = 1;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;
const PINKY_MCP = 17;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Orthonormal palm frame. Origin is the thenar web (thumb CMC ↔ index MCP),
 * the pocket a phone actually sits in.
 */
export interface PalmBasis {
  origin: Vec3;
  longAxis: Vec3;
  widthAxis: Vec3;
  normal: Vec3;
  /** +1 = thumb on the phone's +X (power) bezel; −1 = thumb on −X (volume). */
  thumbSign: 1 | -1;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function projectOnPlane(v: Vec3, normal: Vec3): Vec3 {
  return sub(v, scale(normal, dot(v, normal)));
}

export function thenarWebOrigin(landmarks: HandLandmark[]): Vec3 {
  const thumb = landmarks[THUMB_CMC];
  const index = landmarks[INDEX_MCP];
  return {
    x: (thumb.x + index.x) / 2,
    y: (thumb.y + index.y) / 2,
    z: (thumb.z + index.z) / 2,
  };
}

/**
 * Right hand: thumb on the left (volume) bezel. Left hand: thumb on the right
 * (power) bezel. Unknown: infer from which side of the long axis the thumb sits.
 */
export function thumbBezelSign(
  landmarks: HandLandmark[],
  handedness?: HandSide | null,
): 1 | -1 {
  if (handedness === "Left") return 1;
  if (handedness === "Right") return -1;
  const wrist = landmarks[WRIST];
  const middle = landmarks[MIDDLE_MCP];
  const thumb = landmarks[THUMB_TIP];
  const longX = middle.x - wrist.x;
  const longY = middle.y - wrist.y;
  const rightX = -longY;
  const rightY = longX;
  const side = (thumb.x - wrist.x) * rightX + (thumb.y - wrist.y) * rightY;
  return side >= 0 ? 1 : -1;
}

/**
 * Palm basis from world (preferred) or image landmarks. Axes are orthonormal
 * and the normal faces the camera (negative Z).
 */
export function palmBasisFromLandmarks(
  landmarks: HandLandmark[],
  handedness?: HandSide | null,
): PalmBasis | null {
  if (landmarks.length < 21) return null;
  const wrist = landmarks[WRIST];
  const indexMcp = landmarks[INDEX_MCP];
  const middleMcp = landmarks[MIDDLE_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];
  const origin = thenarWebOrigin(landmarks);

  const n1 = cross(sub(indexMcp, wrist), sub(pinkyMcp, wrist));
  const n2 = cross(sub(middleMcp, wrist), sub(pinkyMcp, wrist));
  let normal = normalize(add(n1, n2));
  if (normal.z > 0) normal = scale(normal, -1);

  let longAxis = projectOnPlane(sub(middleMcp, wrist), normal);
  if (Math.hypot(longAxis.x, longAxis.y, longAxis.z) < 1e-6) {
    longAxis = projectOnPlane(sub(indexMcp, wrist), normal);
  }
  longAxis = normalize(longAxis);

  let widthAxis = normalize(cross(normal, longAxis));
  const anatomical = projectOnPlane(sub(pinkyMcp, landmarks[THUMB_CMC]), normal);
  if (dot(widthAxis, anatomical) < 0) widthAxis = scale(widthAxis, -1);

  return {
    origin,
    longAxis,
    widthAxis,
    normal,
    thumbSign: thumbBezelSign(landmarks, handedness),
  };
}

export function basisPitchRoll(basis: PalmBasis): { pitchRad: number; rollRad: number } {
  const { normal } = basis;
  const pitchRad = Math.min(0.35, Math.max(-0.5, Math.atan2(normal.y, -normal.z)));
  const rollRad = Math.min(0.55, Math.max(-0.55, Math.atan2(normal.x, -normal.z)));
  return { pitchRad, rollRad };
}
