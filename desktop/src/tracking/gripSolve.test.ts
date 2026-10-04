import { describe, expect, it } from "vitest";
import { gripContactError, refineGripPose } from "./gripSolve";
import { landmarksToPhoneAnchor } from "./phoneAnchor";
import type { HandLandmark } from "./types";
import type { PhoneAnchor } from "./phoneAnchor";

function cGrip(): HandLandmark[] {
  const lm = openPalm();
  const curl = (tip: number, mcp: number, amount: number) => {
    lm[tip] = {
      ...lm[tip],
      x: lm[tip].x * (1 - amount) + lm[mcp].x * amount,
      y: lm[tip].y * (1 - amount) + lm[mcp].y * amount,
    };
  };
  curl(8, 5, 0.55);
  curl(12, 9, 0.55);
  curl(16, 13, 0.55);
  curl(20, 17, 0.4);
  return lm;
}

function openPalm(): HandLandmark[] {
  const pts: [number, number][] = [
    [0.45, 0.72],
    [0.42, 0.65],
    [0.44, 0.58],
    [0.46, 0.52],
    [0.48, 0.46],
    [0.5, 0.62],
    [0.52, 0.55],
    [0.54, 0.48],
    [0.56, 0.42],
    [0.48, 0.63],
    [0.5, 0.56],
    [0.52, 0.49],
    [0.54, 0.4],
    [0.46, 0.64],
    [0.47, 0.57],
    [0.48, 0.5],
    [0.49, 0.44],
    [0.42, 0.65],
    [0.41, 0.58],
    [0.4, 0.51],
    [0.39, 0.45],
  ];
  return pts.map(([x, y]) => ({ x, y, z: 0 }));
}

describe("grip solve", () => {
  it("pulls thumb, PIPs, and pinky closer to the long walls than a naive seed", () => {
    const lm = cGrip();
    const solved = landmarksToPhoneAnchor(lm);
    expect(solved).not.toBeNull();
    const naive: PhoneAnchor = {
      ...solved!,
      x: 0.46,
      y: 0.55,
      rotationRad: 0,
      scale: 0.12,
    };
    const refined = refineGripPose(lm, naive);
    expect(gripContactError(lm, refined)).toBeLessThan(gripContactError(lm, naive));
  });
});
