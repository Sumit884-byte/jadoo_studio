import { describe, expect, it } from "vitest";
import { imageDataToSkinMask, paintConfidenceAlpha, skinIndexFromLabels } from "./skinMask";

describe("skin mask", () => {
  it("picks the body-skin class from selfie-multiclass labels", () => {
    expect(skinIndexFromLabels(["background", "hair", "body-skin", "face-skin"])).toBe(2);
    expect(skinIndexFromLabels([])).toBe(2);
  });

  it("reads a grayscale PNG matte from the red channel", () => {
    const image = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 12, 12, 12, 255]) } as ImageData;
    const mask = imageDataToSkinMask(image);
    expect(mask.data[0]).toBe(1);
    expect(mask.data[1]).toBeCloseTo(12 / 255, 5);
  });

  it("keeps high-confidence skin and drops background", () => {
    const dest = { width: 2, height: 1, data: new Uint8ClampedArray(8) } as ImageData;
    paintConfidenceAlpha(dest, { data: new Float32Array([0.9, 0.1]), width: 2, height: 1 }, 0.42);
    expect(dest.data[3]).toBe(255);
    expect(dest.data[7]).toBe(0);
  });
});
