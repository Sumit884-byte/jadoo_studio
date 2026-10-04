import { describe, expect, it } from "vitest";
import { trackingAt } from "./motionPlayback";
import type { MotionSample } from "./takeTypes";
import { formatDuration } from "./takeTypes";

function sample(timeMs: number, x: number): MotionSample {
  return {
    timeMs,
    landmarks: null,
    hands: [],
    confidence: 1,
    phoneAnchor: {
      x,
      y: 0.5,
      rotationRad: 0,
      scale: 0.2,
      pitchRad: 0,
      rollRad: 0,
    },
  };
}

describe("motion playback", () => {
  it("returns null for an empty take", () => {
    expect(trackingAt([], 0)).toBeNull();
  });

  it("interpolates between samples", () => {
    const motion = [sample(0, 0.2), sample(100, 0.8)];
    expect(trackingAt(motion, 10)?.phoneAnchor?.x).toBeCloseTo(0.26);
    expect(trackingAt(motion, 50)?.phoneAnchor?.x).toBeCloseTo(0.5);
    expect(trackingAt(motion, 200)?.phoneAnchor?.x).toBeCloseTo(0.8);
  });
});

describe("formatDuration", () => {
  it("formats mm:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65000)).toBe("1:05");
  });
});
