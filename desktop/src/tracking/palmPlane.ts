import type { HandLandmark } from "./types";

const WRIST = 0;
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;
const PINKY_MCP = 17;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PalmPlane {
  origin: Vec3;
  normal: Vec3;
  pitchRad: number;
  rollRad: number;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Palm plane from wrist + MCP triad. Phone back stays parallel to this plane. */
export function palmPlaneFromLandmarks(landmarks: HandLandmark[]): PalmPlane {
  const wrist = landmarks[WRIST];
  const indexMcp = landmarks[INDEX_MCP];
  const middleMcp = landmarks[MIDDLE_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];

  const origin: Vec3 = {
    x: (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) / 4,
    y: (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) / 4,
    z: (wrist.z + indexMcp.z + middleMcp.z + pinkyMcp.z) / 4,
  };

  const n1 = cross(sub(indexMcp, wrist), sub(pinkyMcp, wrist));
  const n2 = cross(sub(middleMcp, wrist), sub(pinkyMcp, wrist));
  let normal = normalize(add(n1, n2));
  // MediaPipe: more negative z is closer to camera. Face the viewer.
  if (normal.z > 0) normal = { x: -normal.x, y: -normal.y, z: -normal.z };

  return {
    origin,
    normal,
    pitchRad: clamp(Math.atan2(normal.y, -normal.z), -0.5, 0.35),
    rollRad: clamp(Math.atan2(normal.x, -normal.z), -0.55, 0.55),
  };
}
