import { describe, expect, it } from "vitest";
import { palmPlaneFromLandmarks } from "./palmPlane";
import type { HandLandmark } from "./types";

function lm(x: number, y: number, z: number): HandLandmark {
  return { x, y, z };
}

describe("palm plane", () => {
  it("faces the camera with zero tilt when the palm is flat", () => {
    const landmarks = Array.from({ length: 21 }, () => lm(0.5, 0.5, 0));
    landmarks[0] = lm(0.5, 0.7, 0);
    landmarks[5] = lm(0.58, 0.55, 0);
    landmarks[9] = lm(0.5, 0.54, 0);
    landmarks[17] = lm(0.42, 0.55, 0);
    const plane = palmPlaneFromLandmarks(landmarks);
    expect(plane.pitchRad).toBeCloseTo(0, 5);
    expect(plane.rollRad).toBeCloseTo(0, 5);
    expect(plane.normal.z).toBeLessThan(0);
  });

  it("rolls when one side of the palm is closer to the camera", () => {
    const landmarks = Array.from({ length: 21 }, () => lm(0.5, 0.5, 0));
    landmarks[0] = lm(0.5, 0.7, 0);
    landmarks[5] = lm(0.58, 0.55, -0.06);
    landmarks[9] = lm(0.5, 0.54, -0.02);
    landmarks[17] = lm(0.42, 0.55, 0.02);
    const plane = palmPlaneFromLandmarks(landmarks);
    expect(Math.abs(plane.rollRad)).toBeGreaterThan(0.05);
  });
});
