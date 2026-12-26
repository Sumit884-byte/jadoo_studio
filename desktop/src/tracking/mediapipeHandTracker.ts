import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { PhoneOverlayMode } from "../core/settings";
import type { HandProfile } from "./handProfile";
import { measureHand } from "./handProfile";
import { landmarksToPhoneAnchor } from "./phoneAnchor";
import { AnchorSmoother } from "./smoothing";
import type { HandLandmark, HandSide, HandTracker, HandTrackerOptions, HandTrackingResult } from "./types";
import { emptyTrackingResult } from "./types";

const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const MODEL_PATH = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;
const HOLD_MS = 200;

function mapHands(hands: { x: number; y: number; z: number }[][] | undefined): HandLandmark[][] {
  if (!hands) return [];
  return hands.map((hand) => hand.map((lm) => ({ x: lm.x, y: lm.y, z: lm.z })));
}

function readHandedness(result: HandLandmarkerResult, index: number): HandSide | null {
  const cat = result.handedness?.[index]?.[0] ?? result.handednesses?.[index]?.[0];
  const name = cat?.categoryName;
  if (name === "Left" || name === "Right") return name;
  return null;
}

function pickPhoneHandIndex(
  hands: HandLandmark[][],
  profile: HandProfile | null,
  aspect: number,
  holding: boolean,
): number {
  let best: { index: number; score: number } | null = null;
  for (let i = 0; i < hands.length; i += 1) {
    const hand = hands[i];
    if (!landmarksToPhoneAnchor(hand, profile, { aspect, holding })) continue;
    const metrics = measureHand(hand);
    const score = (metrics?.palmWidth ?? 0) - (metrics?.fingerOpenness ?? 0) * 0.01;
    if (!best || score > best.score) best = { index: i, score };
  }
  return best?.index ?? 0;
}

export class MediaPipeHandTracker implements HandTracker {
  private landmarker: HandLandmarker | null = null;
  private smoother: AnchorSmoother;
  private lastGood: HandTrackingResult | null = null;
  private handProfile: HandProfile | null;
  private overlayMode: PhoneOverlayMode;
  private readonly numHands: number;

  constructor(options: HandTrackerOptions) {
    this.smoother = new AnchorSmoother(options.smoothingStrength);
    this.handProfile = options.handProfile ?? null;
    this.overlayMode = options.overlayMode ?? "virtual";
    this.numHands = options.numHands ?? 2;
  }

  setHandProfile(profile: HandProfile | null): void {
    this.handProfile = profile;
  }

  setOverlayMode(mode: PhoneOverlayMode): void {
    this.overlayMode = mode;
  }

  async init(): Promise<void> {
    if (this.landmarker) return;
    const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
    const baseOptions = {
      modelAssetPath: MODEL_PATH,
    };
    const common = {
      runningMode: "VIDEO" as const,
      numHands: this.numHands,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    };
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: "GPU" },
        ...common,
      });
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: "CPU" },
        ...common,
      });
    }
  }

  async processFrame(
    video: HTMLVideoElement,
    timestampMs: number,
  ): Promise<HandTrackingResult> {
    if (!this.landmarker || video.readyState < 2) {
      return emptyTrackingResult(timestampMs);
    }

    let result: HandLandmarkerResult;
    try {
      result = this.landmarker.detectForVideo(video, timestampMs);
    } catch {
      return this.holdOrClear(timestampMs, [], [], 0);
    }

    const hands = mapHands(result.landmarks);
    const worldHands = mapHands(result.worldLandmarks);
    if (hands.length === 0) {
      return this.holdOrClear(timestampMs, [], worldHands, 0);
    }

    const aspect = video.videoWidth / Math.max(1, video.videoHeight);
    const holding = this.lastGood !== null;
    const index = pickPhoneHandIndex(hands, this.handProfile, aspect, holding);
    const landmarks = hands[index] ?? null;
    const worldLandmarks = worldHands[index] ?? null;
    const handedness = readHandedness(result, index);
    const score =
      result.handedness[index]?.[0]?.score ??
      result.handednesses?.[index]?.[0]?.score ??
      0.7;
    const raw = landmarks
      ? landmarksToPhoneAnchor(landmarks, this.handProfile, {
          worldLandmarks,
          handedness,
          overlayMode: this.overlayMode,
          aspect,
          holding,
        })
      : null;
    if (!raw) {
      return this.holdOrClear(timestampMs, hands, worldHands, score, landmarks, worldLandmarks, handedness);
    }
    const phoneAnchor = this.smoother.smooth(raw, timestampMs);
    const next: HandTrackingResult = {
      timestampMs,
      landmarks,
      hands,
      worldLandmarks,
      worldHands,
      handedness,
      confidence: score,
      phoneAnchor,
    };
    this.lastGood = next;
    return next;
  }

  private holdOrClear(
    timestampMs: number,
    hands: HandLandmark[][],
    worldHands: HandLandmark[][],
    confidence: number,
    landmarks: HandTrackingResult["landmarks"] = hands[0] ?? null,
    worldLandmarks: HandTrackingResult["worldLandmarks"] = worldHands[0] ?? null,
    handedness: HandTrackingResult["handedness"] = null,
  ): HandTrackingResult {
    if (this.lastGood && timestampMs - this.lastGood.timestampMs < HOLD_MS) {
      return {
        timestampMs,
        landmarks: landmarks ?? this.lastGood.landmarks,
        hands: hands.length ? hands : this.lastGood.hands,
        worldLandmarks: worldLandmarks ?? this.lastGood.worldLandmarks,
        worldHands: worldHands.length ? worldHands : this.lastGood.worldHands,
        handedness: handedness ?? this.lastGood.handedness,
        confidence: Math.max(confidence, this.lastGood.confidence * 0.65),
        phoneAnchor: this.lastGood.phoneAnchor,
      };
    }
    this.smoother.reset();
    this.lastGood = null;
    return {
      timestampMs,
      landmarks,
      hands,
      worldLandmarks,
      worldHands,
      handedness,
      confidence,
      phoneAnchor: null,
    };
  }

  async dispose(): Promise<void> {
    this.landmarker?.close();
    this.landmarker = null;
    this.smoother.reset();
    this.lastGood = null;
  }
}
