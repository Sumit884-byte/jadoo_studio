import { describe, expect, it } from "vitest";
import { cropMaskToFinger, distToSegment, isFingerColor, radiusAtPoint } from "./fingerCrop";

describe("finger crop", () => {
  it("measures distance to a segment", () => {
    expect(distToSegment(0, 1, 0, 0, 0, 2).dist).toBeCloseTo(0, 5);
    expect(distToSegment(3, 0, 0, 0, 4, 0).dist).toBeCloseTo(0, 5);
    expect(distToSegment(0, 2, 0, 0, 4, 0).dist).toBeCloseTo(2, 5);
  });

  it("interpolates radius along the finger", () => {
    const r = radiusAtPoint(5, 0, [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ], [10, 4]);
    expect(r).toBeCloseTo(7, 5);
  });

  it("keeps skin-like pixels and drops a bright wall", () => {
    const skin = { r: 196, g: 142, b: 118 };
    expect(isFingerColor(skin, [skin])).toBe(true);
    expect(isFingerColor({ r: 240, g: 228, b: 220 }, [skin])).toBe(false);
  });

  it("keeps a real fingertip that sits outside a tight sausage", () => {
    const w = 16;
    const h = 8;
    const imageData = (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData;
    const mask = imageData(w, h);
    const frame = imageData(w, h);
    const skin = { r: 196, g: 142, b: 118 };
    const wall = { r: 240, g: 228, b: 220 };
    for (let i = 0; i < mask.data.length; i += 4) {
      mask.data[i + 3] = 255;
      const x = (i / 4) % w;
      const pixel = x >= 6 ? skin : wall;
      frame.data[i] = pixel.r;
      frame.data[i + 1] = pixel.g;
      frame.data[i + 2] = pixel.b;
      frame.data[i + 3] = 255;
    }
    cropMaskToFinger(mask, frame, [{ x: 8, y: 3.5 }, { x: 8, y: 4.5 }], [2, 2]);
    const edge = ((3 * w + 11) * 4) + 3;
    const bg = ((3 * w + 1) * 4) + 3;
    expect(mask.data[edge]).toBe(255);
    expect(mask.data[bg]).toBe(0);
  });
});
