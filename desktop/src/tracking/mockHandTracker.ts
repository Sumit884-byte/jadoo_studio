import type { HandTracker, HandTrackerOptions, HandTrackingResult } from "./types";

/**
 * Placeholder tracker for UI/dev. Replace with MediaPipe (or native) adapter;
 * benchmark against clips in /benchmarks.
 */
export class MockHandTracker implements HandTracker {
  private lastAnchor: HandTrackingResult["phoneAnchor"] = {
    x: 0.5,
    y: 0.55,
    rotationRad: -0.15,
    scale: 0.22,
    pitchRad: 0.08,
    rollRad: -0.04,
  };

  constructor(private options: HandTrackerOptions) {}

  async init(): Promise<void> {
    /* load wasm models from app bundle */
  }

  async processFrame(
    _video: HTMLVideoElement,
    timestampMs: number,
  ): Promise<HandTrackingResult> {
    const wobble = Math.sin(timestampMs / 400) * 0.01;
    this.lastAnchor = {
      x: 0.5 + wobble,
      y: 0.55 + wobble * 0.5,
      rotationRad: -0.15 + wobble,
      scale: 0.22,
      pitchRad: 0.08 + wobble * 0.4,
      rollRad: -0.04 + wobble * 0.3,
    };

    return {
      timestampMs,
      landmarks: null,
      hands: [],
      worldLandmarks: null,
      worldHands: [],
      handedness: null,
      confidence: 0.85 * this.options.smoothingStrength,
      phoneAnchor: this.lastAnchor,
    };
  }

  setHandProfile(): void {}

  setOverlayMode(): void {}

  async dispose(): Promise<void> {}
}
