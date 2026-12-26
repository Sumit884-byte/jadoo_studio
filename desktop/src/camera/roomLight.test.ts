import { describe, expect, it } from "vitest";
import { analyzeRoomLight, blendRoomLight } from "./roomLight";

function frame(w: number, h: number, at: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) data.set([...at(x, y), 255], (y * w + x) * 4);
  }
  return data;
}

describe("analyzeRoomLight", () => {
  it("reads an even grey room as neutral, undirected, normal light", () => {
    const light = analyzeRoomLight(frame(32, 18, () => [149, 149, 149]), 32, 18);
    expect(light.gain).toBeCloseTo(1, 1);
    expect(light.dirX).toBeCloseTo(0, 5);
    expect(light.dirY).toBeCloseTo(0, 5);
    for (const c of light.tint) expect(c).toBeCloseTo(1, 5);
  });

  it("points at the bright side of the displayed frame", () => {
    const left = analyzeRoomLight(frame(32, 18, (x) => (x < 12 ? [220, 220, 220] : [60, 60, 60])), 32, 18);
    expect(left.dirX).toBeLessThan(-0.5);
    const top = analyzeRoomLight(frame(32, 18, (_, y) => (y < 6 ? [220, 220, 220] : [60, 60, 60])), 32, 18);
    expect(top.dirY).toBeGreaterThan(0.5);
  });

  it("dims with the room and follows a warm lamp", () => {
    const dim = analyzeRoomLight(frame(32, 18, () => [40, 40, 40]), 32, 18);
    expect(dim.gain).toBeLessThan(0.5);
    const warm = analyzeRoomLight(frame(32, 18, () => [150, 125, 95]), 32, 18);
    expect(warm.tint[0]).toBeGreaterThan(warm.tint[1]);
    expect(warm.tint[1]).toBeGreaterThan(warm.tint[2]);
  });

  it("does not take the light colour from a saturated object", () => {
    const light = analyzeRoomLight(frame(32, 18, (x) => (x < 12 ? [220, 10, 10] : [124, 124, 124])), 32, 18);
    for (const c of light.tint) expect(c).toBeCloseTo(1, 1);
  });

  it("stays finite on a black frame and blends between readings", () => {
    const black = analyzeRoomLight(frame(8, 8, () => [0, 0, 0]), 8, 8);
    expect(Object.values(black).flat().every(Number.isFinite)).toBe(true);
    const mid = blendRoomLight({ ...black, gain: 0.4 }, { ...black, gain: 1.4 }, 0.5);
    expect(mid.gain).toBeCloseTo(0.9, 5);
  });
});
