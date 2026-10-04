import type { PhoneOverlayMode } from "../core/settings";
import type { HandProfile } from "./handProfile";
import type { PhoneAnchor } from "./phoneAnchor";

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

/** MediaPipe handedness from the person's point of view. */
export type HandSide = "Left" | "Right";

export interface HandTrackingResult {
  timestampMs: number;
  landmarks: HandLandmark[] | null;
  hands: HandLandmark[][];
  /** World-space landmarks (meters) for the phone hand. */
  worldLandmarks: HandLandmark[] | null;
  worldHands: HandLandmark[][];
  handedness: HandSide | null;
  confidence: number;
  phoneAnchor: PhoneAnchor | null;
}

export interface HandTrackerOptions {
  maxFps: number;
  smoothingStrength: number;
  numHands?: number;
  handProfile?: HandProfile | null;
  overlayMode?: PhoneOverlayMode;
}

export interface HandTracker {
  init(): Promise<void>;
  processFrame(
    video: HTMLVideoElement,
    timestampMs: number,
  ): Promise<HandTrackingResult>;
  setHandProfile(profile: HandProfile | null): void;
  setOverlayMode(mode: PhoneOverlayMode): void;
  dispose(): Promise<void>;
}

export function emptyTrackingResult(timestampMs: number): HandTrackingResult {
  return {
    timestampMs,
    landmarks: null,
    hands: [],
    worldLandmarks: null,
    worldHands: [],
    handedness: null,
    confidence: 0,
    phoneAnchor: null,
  };
}
