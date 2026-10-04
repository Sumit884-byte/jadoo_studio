import { describe, expect, it } from "vitest";
import { FRONT_FINGERS, fingerSizeRef, shouldDrawFrontFinger } from "./frontFingers";
import type { DisplayPhoneRect } from "./phoneBounds";
import type { HandLandmark } from "./types";

function lm(x: number, y: number, z: number): HandLandmark {
  return { x, y, z };
}

const phone: DisplayPhoneRect = {
  cx: 0.5,
  cy: 0.5,
  halfW: 0.08,
  halfH: 0.16,
  rotationRad: 0,
};

describe("front finger overlay", () => {
  it("overlays only the thumb and pinky distal joints", () => {
    expect(FRONT_FINGERS).toHaveLength(2);
    expect(FRONT_FINGERS[0].joints).toEqual([2, 3, 4]);
    expect(FRONT_FINGERS[1].joints).toEqual([18, 19, 20]);
  });

  it("keeps a thumb that sits on the bezel and is closer than the palm", () => {
    const landmarks = Array.from({ length: 21 }, () => lm(0.5, 0.5, 0));
    landmarks[2] = lm(0.58, 0.5, -0.02);
    landmarks[3] = lm(0.6, 0.48, -0.025);
    landmarks[4] = lm(0.62, 0.46, -0.03);
    expect(shouldDrawFrontFinger(landmarks, FRONT_FINGERS[0], phone, 0)).toBe(true);
  });

  it("does not shrink overlay fingers when a C-grip cups the palm", () => {
    const phonePx = 80;
    expect(fingerSizeRef(36, phonePx)).toBeGreaterThan(80);
    expect(fingerSizeRef(120, phonePx)).toBe(120);
  });

  it("rejects a distant finger that does not meet the phone", () => {
    const landmarks = Array.from({ length: 21 }, () => lm(0.1, 0.1, 0.02));
    expect(shouldDrawFrontFinger(landmarks, FRONT_FINGERS[0], phone, 0)).toBe(false);
  });
});
