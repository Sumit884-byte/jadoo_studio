import type { PhoneOverlayMode } from "../core/settings";
import { refineGripPose } from "./gripSolve";
import { PHONE_WIDTH_PER_PALM_WIDTH, type HandProfile } from "./handProfile";
import { basisPitchRoll, palmBasisFromLandmarks, thenarWebOrigin } from "./palmBasis";
import { PHONE_HEIGHT_RATIO } from "./phoneBounds";
import type { HandLandmark, HandSide } from "./types";

/** MediaPipe hand landmark indices (single hand). */
const WRIST = 0;
const INDEX_MCP = 5;
const MIDDLE_TIP = 12;
const PINKY_MCP = 17;
const INDEX_TIP = 8;
const THUMB_IP = 3;
const THUMB_TIP = 4;
const INDEX_PIP = 6;
const MIDDLE_PIP = 10;
const PINKY_TIP = 20;

export interface PhoneAnchor {
  x: number;
  y: number;
  rotationRad: number;
  /** Phone width as a fraction of the preview width (0–1). */
  scale: number;
  /** Tilt toward/away from camera, radians. */
  pitchRad: number;
  /** Side tilt from index–pinky depth, radians. */
  rollRad: number;
}

export interface PhoneAnchorOptions {
  worldLandmarks?: HandLandmark[] | null;
  handedness?: HandSide | null;
  overlayMode?: PhoneOverlayMode;
  /**
   * Frame width / height. Landmarks are normalized per axis, so on a 16:9 frame a
   * vertical distance reads 1.78× longer than the same horizontal one. Without this
   * the phone grows up to ~40% when the knuckle line tilts. Default 1 = already square.
   */
  aspect?: number;
  /** The phone is already in this hand: allow a slightly looser grip, so it does not blink at the limit. */
  holding?: boolean;
}

/** Bezel-to-bezel width of a real phone in the grip (thumb IP → finger PIPs). */
export function deviceGripWidth(landmarks: HandLandmark[]): number {
  const face = deviceFace(landmarks);
  return face.scale;
}

function deviceFace(landmarks: HandLandmark[]): { x: number; y: number; scale: number } {
  const thumb = landmarks[THUMB_IP] ?? landmarks[THUMB_TIP];
  const indexPip = landmarks[INDEX_PIP];
  const middlePip = landmarks[MIDDLE_PIP] ?? indexPip;
  const farX = (indexPip.x + middlePip.x) / 2;
  const farY = (indexPip.y + middlePip.y) / 2;
  return {
    x: (thumb.x + farX) / 2,
    y: (thumb.y + farY) / 2,
    scale: Math.hypot(thumb.x - farX, thumb.y - farY),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Map camera-space anchor to mirrored selfie preview coordinates. */
export function toMirroredPreviewAnchor(anchor: PhoneAnchor): PhoneAnchor {
  return {
    x: 1 - anchor.x,
    y: anchor.y,
    rotationRad: -anchor.rotationRad,
    scale: anchor.scale,
    pitchRad: anchor.pitchRad,
    rollRad: -anchor.rollRad,
  };
}

export function isPlausiblePalmPresentation(landmarks: HandLandmark[]): boolean {
  const wrist = landmarks[WRIST];
  const indexMcp = landmarks[INDEX_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];
  const middleTip = landmarks[MIDDLE_TIP];

  const palmWidth = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
  if (palmWidth < 0.028 || palmWidth > 0.55) return false;

  const fingerReach = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
  const gripSpan = Math.hypot(
    landmarks[THUMB_TIP].x - landmarks[PINKY_TIP].x,
    landmarks[THUMB_TIP].y - landmarks[PINKY_TIP].y,
  );
  if (fingerReach < palmWidth * 0.5 && gripSpan < palmWidth * 0.7) return false;

  const indexReach = Math.hypot(landmarks[INDEX_TIP].x - wrist.x, landmarks[INDEX_TIP].y - wrist.y);
  if (indexReach < palmWidth * 0.4 && fingerReach < palmWidth * 0.5) return false;

  return true;
}

/** Fingers may open this much further while the phone is already held. */
const HOLDING_SLACK = 0.3;

/** Thumb + pinky can hold a 6.1″ body; fingers are not a flat wave or a pinch. */
export function isPhoneHoldPose(landmarks: HandLandmark[], holding = false): boolean {
  if (!isPlausiblePalmPresentation(landmarks)) return false;
  const wrist = landmarks[WRIST];
  const indexMcp = landmarks[INDEX_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];
  const middleTip = landmarks[MIDDLE_TIP];
  const palmWidth = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
  const fingerReach = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
  const gripSpan = Math.hypot(
    landmarks[THUMB_TIP].x - landmarks[PINKY_TIP].x,
    landmarks[THUMB_TIP].y - landmarks[PINKY_TIP].y,
  );
  if (gripSpan < palmWidth * (holding ? 0.8 : 0.95)) return false;
  const openness = fingerReach / palmWidth;
  if (openness > 2.55 + (holding ? HOLDING_SLACK : 0) || openness < 0.85) return false;
  return true;
}

function seedFromPalm(
  landmarks: HandLandmark[],
  profile?: HandProfile | null,
  extras?: PhoneAnchorOptions,
): PhoneAnchor {
  const indexMcp = landmarks[INDEX_MCP];
  const pinkyMcp = landmarks[PINKY_MCP];
  const world = extras?.worldLandmarks?.length === landmarks.length ? extras.worldLandmarks : null;
  const basis = palmBasisFromLandmarks(world ?? landmarks, extras?.handedness);
  const origin = thenarWebOrigin(landmarks);

  const palmWidth = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
  const ratio = profile?.phoneWidthPerPalmWidth ?? PHONE_WIDTH_PER_PALM_WIDTH;
  const onDevice = extras?.overlayMode === "onDevice";
  const face = onDevice ? deviceFace(landmarks) : null;
  const scale = onDevice
    ? clamp(face!.scale, 0.02, 0.5)
    : clamp(palmWidth * ratio, 0.02, 0.42);

  const longX = basis?.longAxis.x ?? 0;
  const longY = basis?.longAxis.y ?? -1;
  const axisLen = Math.hypot(longX, longY) || 1;
  const dirX = longX / axisLen;
  const dirY = longY / axisLen;

  const halfH = (scale * PHONE_HEIGHT_RATIO) / 2;
  // Virtual: thenar pocket, shifted toward the wrist. On-device: sit on
  // the real phone face between the thumb and the curled fingers.
  const cx = onDevice ? face!.x : origin.x - dirX * halfH * 0.22;
  const cy = onDevice ? face!.y : origin.y - dirY * halfH * 0.22;
  const rotationRad = Math.atan2(dirX, -dirY);
  const tilt = basis ? basisPitchRoll(basis) : { pitchRad: 0, rollRad: 0 };

  return {
    x: cx,
    y: cy,
    rotationRad,
    scale,
    pitchRad: tilt.pitchRad,
    rollRad: tilt.rollRad,
  };
}

/**
 * Place a 6.1″ phone in the thenar web (the pocket of a C-grip), then
 * refine so thumb / PIPs / pinky rest on the long walls — not on the glass.
 */
export function landmarksToPhoneAnchor(
  landmarks: HandLandmark[],
  profile?: HandProfile | null,
  extras?: PhoneAnchorOptions,
): PhoneAnchor | null {
  const aspect = extras?.aspect && extras.aspect > 0 ? extras.aspect : 1;
  // Judge the grip and solve in width units on both axes, then hand y back in frame units.
  // Checking the raw landmarks made upright 16:9 grips read as a flat wave.
  const square =
    aspect === 1 ? landmarks : landmarks.map((lm) => ({ x: lm.x, y: lm.y / aspect, z: lm.z }));
  if (!isPhoneHoldPose(square, extras?.holding)) return null;
  const seed = seedFromPalm(square, profile, extras);
  const pose = refineGripPose(square, seed, extras?.handedness);
  return { ...pose, y: pose.y * aspect };
}
