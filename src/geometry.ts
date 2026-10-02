import { CHAMBER_IDS, type ChamberId, type Point } from "./types.ts";

export const HYSTERESIS_PX = 28;

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;

export type Landmark = {
  x: number;
  y: number;
  z: number;
  visibility?: number;
};

export type PoseReading = {
  anchors: Record<ChamberId, Point>;
  wrist: Point;
  pressing: boolean;
};

export function coverPoint(
  nx: number,
  ny: number,
  videoWidth: number,
  videoHeight: number,
  boxWidth: number,
  boxHeight: number,
): Point {
  const videoAspect = videoWidth / Math.max(videoHeight, 1);
  const boxAspect = boxWidth / Math.max(boxHeight, 1);
  let renderWidth = boxWidth;
  let renderHeight = boxHeight;
  let offsetX = 0;
  let offsetY = 0;
  if (videoAspect > boxAspect) {
    renderHeight = boxHeight;
    renderWidth = boxHeight * videoAspect;
    offsetX = (boxWidth - renderWidth) / 2;
  } else {
    renderWidth = boxWidth;
    renderHeight = boxWidth / videoAspect;
    offsetY = (boxHeight - renderHeight) / 2;
  }
  return {
    x: offsetX + nx * renderWidth,
    y: offsetY + ny * renderHeight,
  };
}

function visible(mark: Landmark | undefined): mark is Landmark {
  return Boolean(mark && (mark.visibility ?? 1) > 0.45);
}

export function readPose(
  landmarks: Landmark[],
  videoWidth: number,
  videoHeight: number,
  boxWidth: number,
  boxHeight: number,
): PoseReading | null {
  const leftShoulder = landmarks[LEFT_SHOULDER];
  const rightShoulder = landmarks[RIGHT_SHOULDER];
  const leftHip = landmarks[LEFT_HIP];
  const rightHip = landmarks[RIGHT_HIP];
  const leftWrist = landmarks[LEFT_WRIST];
  const rightWrist = landmarks[RIGHT_WRIST];
  if (
    !visible(leftShoulder) ||
    !visible(rightShoulder) ||
    !visible(leftHip) ||
    !visible(rightHip)
  ) {
    return null;
  }

  const toPoint = (mark: Landmark): Point =>
    coverPoint(1 - mark.x, mark.y, videoWidth, videoHeight, boxWidth, boxHeight);

  const shoulders = [toPoint(leftShoulder), toPoint(rightShoulder)];
  const hips = [toPoint(leftHip), toPoint(rightHip)];
  const midX = (shoulders[0].x + shoulders[1].x + hips[0].x + hips[1].x) / 4;
  const shoulderY = (shoulders[0].y + shoulders[1].y) / 2;
  const hipY = (hips[0].y + hips[1].y) / 2;
  const span = Math.max(Math.abs(shoulders[0].x - shoulders[1].x), 48);

  const anchors: Record<ChamberId, Point> = {
    signal: { x: midX, y: shoulderY - span * 0.95 },
    state: { x: midX, y: (shoulderY + hipY) / 2 },
    ingress: { x: midX + span * 1.25, y: shoulderY + span * 0.55 },
    egress: { x: midX - span * 1.25, y: shoulderY + span * 0.55 },
    store: { x: midX, y: hipY + span * 0.42 },
  };

  const wrists = [leftWrist, rightWrist].filter(visible);
  if (wrists.length === 0) {
    return { anchors, wrist: anchors.state, pressing: false };
  }

  const wristPoints = wrists.map((mark) => ({
    point: toPoint(mark),
    z: mark.z,
  }));
  wristPoints.sort(
    (a, b) =>
      Math.hypot(b.point.x - midX, b.point.y - shoulderY) -
      Math.hypot(a.point.x - midX, a.point.y - shoulderY),
  );
  const gesturing = wristPoints[0];
  const hipZ = (leftHip.z + rightHip.z) / 2;
  return {
    anchors,
    wrist: gesturing.point,
    pressing: gesturing.z < hipZ - 0.08,
  };
}

export function silhouetteAnchors(width: number, height: number): Record<ChamberId, Point> {
  return {
    signal: { x: width * 0.5, y: height * 0.16 },
    state: { x: width * 0.5, y: height * 0.4 },
    ingress: { x: width * 0.72, y: height * 0.46 },
    egress: { x: width * 0.28, y: height * 0.46 },
    store: { x: width * 0.5, y: height * 0.7 },
  };
}

export function pickChamber(
  point: Point,
  anchors: Record<ChamberId, Point>,
  previous: ChamberId,
  hysteresis = HYSTERESIS_PX,
): ChamberId {
  let best = previous;
  let bestDistance = Math.hypot(point.x - anchors[previous].x, point.y - anchors[previous].y);
  for (const id of CHAMBER_IDS) {
    const distance = Math.hypot(point.x - anchors[id].x, point.y - anchors[id].y);
    if (distance + hysteresis < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}

export function chamberByKey(key: string): ChamberId | null {
  const found = CHAMBER_IDS.find((_, index) => String(index + 1) === key);
  return found ?? null;
}
