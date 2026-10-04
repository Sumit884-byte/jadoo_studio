import type { HandLandmark } from "./types";

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const INDEX_TIP = 8;
const MIDDLE_MCP = 9;
const MIDDLE_TIP = 12;
const RING_TIP = 16;
const PINKY_MCP = 17;
const PINKY_TIP = 20;

/** 6.1″ phone is ~84% of an adult palm (index MCP → pinky MCP). */
export const PHONE_WIDTH_PER_PALM_WIDTH = 0.84;

export interface HandMetrics {
  palmWidth: number;
  palmLength: number;
  handSpan: number;
  fingerOpenness: number;
  wristY: number;
}

export interface HandProfile {
  palmWidthNorm: number;
  palmLengthNorm: number;
  handSpanNorm: number;
  phoneWidthPerPalmWidth: number;
  capturedAt: string;
}

export function measureHand(landmarks: HandLandmark[]): HandMetrics | null {
  if (landmarks.length < 21) return null;
  const wrist = landmarks[WRIST];
  const indexMcp = landmarks[INDEX_MCP];
  const middleMcp = landmarks[MIDDLE_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];
  const middleTip = landmarks[MIDDLE_TIP];
  const thumbTip = landmarks[THUMB_TIP];
  const pinkyTip = landmarks[PINKY_TIP];

  const palmWidth = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
  const palmLength = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y);
  const handSpan = Math.hypot(thumbTip.x - pinkyTip.x, thumbTip.y - pinkyTip.y);
  const fingerReach = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
  if (palmWidth < 1e-4) return null;

  return {
    palmWidth,
    palmLength,
    handSpan,
    fingerOpenness: fingerReach / palmWidth,
    wristY: wrist.y,
  };
}

export function isOpenSpreadHand(metrics: HandMetrics): boolean {
  if (metrics.palmWidth < 0.035 || metrics.palmWidth > 0.5) return false;
  if (metrics.fingerOpenness < 1.05) return false;
  if (metrics.handSpan < metrics.palmWidth * 1.08) return false;
  return true;
}

function fingerExtended(landmarks: HandLandmark[], mcp: number, tip: number, palmWidth: number): boolean {
  const reach = Math.hypot(landmarks[tip].x - landmarks[mcp].x, landmarks[tip].y - landmarks[mcp].y);
  return reach >= palmWidth * 0.7;
}

export function isFullySpread(landmarks: HandLandmark[]): boolean {
  const metrics = measureHand(landmarks);
  if (!metrics || !isOpenSpreadHand(metrics)) return false;
  return (
    fingerExtended(landmarks, INDEX_MCP, INDEX_TIP, metrics.palmWidth) &&
    fingerExtended(landmarks, MIDDLE_MCP, MIDDLE_TIP, metrics.palmWidth) &&
    fingerExtended(landmarks, PINKY_MCP, PINKY_TIP, metrics.palmWidth) &&
    fingerExtended(landmarks, 13, RING_TIP, metrics.palmWidth)
  );
}

export type SelfiePoseStatus = { ok: true } | { ok: false; reason: string };

export function selfiePoseStatus(hands: HandLandmark[][]): SelfiePoseStatus {
  if (hands.length === 0) return { ok: false, reason: "Step back so both hands are in the frame" };
  if (hands.length === 1) return { ok: false, reason: "Raise your other hand — we need both" };
  if (!isFullySpread(hands[0]) || !isFullySpread(hands[1])) {
    return { ok: false, reason: "Spread all fingers wide on both hands" };
  }
  const a = measureHand(hands[0]);
  const b = measureHand(hands[1]);
  if (!a || !b) return { ok: false, reason: "Keep both palms facing the camera" };
  if (a.wristY > 0.8 || b.wristY > 0.8) {
    return { ok: false, reason: "Lift both hands a bit higher" };
  }
  const ratio = a.palmWidth / b.palmWidth;
  if (ratio < 0.62 || ratio > 1.6) {
    return { ok: false, reason: "Hold both hands at a similar distance from the camera" };
  }
  return { ok: true };
}

export function isTwoHandSelfiePose(hands: HandLandmark[][]): boolean {
  return selfiePoseStatus(hands).ok;
}

export function buildHandProfile(hands: HandLandmark[][]): HandProfile | null {
  if (!isTwoHandSelfiePose(hands)) return null;
  const metrics = hands.map(measureHand).filter((m): m is HandMetrics => m !== null);
  if (metrics.length < 2) return null;
  const avg = (fn: (m: HandMetrics) => number) => metrics.reduce((s, m) => s + fn(m), 0) / metrics.length;
  return {
    palmWidthNorm: avg((m) => m.palmWidth),
    palmLengthNorm: avg((m) => m.palmLength),
    handSpanNorm: avg((m) => m.handSpan),
    phoneWidthPerPalmWidth: PHONE_WIDTH_PER_PALM_WIDTH,
    capturedAt: new Date().toISOString(),
  };
}
