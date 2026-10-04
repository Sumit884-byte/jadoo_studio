import { describe, expect, it } from "vitest";
import {
  buildHandProfile,
  isFullySpread,
  isTwoHandSelfiePose,
  measureHand,
  PHONE_WIDTH_PER_PALM_WIDTH,
  selfiePoseStatus,
} from "./handProfile";
import type { HandLandmark } from "./types";

function openPalm(ox = 0, oy = 0): HandLandmark[] {
  const pts: [number, number][] = [
    [0.45, 0.62],
    [0.38, 0.56],
    [0.34, 0.49],
    [0.31, 0.43],
    [0.27, 0.37],
    [0.5, 0.52],
    [0.52, 0.45],
    [0.54, 0.38],
    [0.56, 0.32],
    [0.48, 0.53],
    [0.5, 0.46],
    [0.52, 0.39],
    [0.54, 0.3],
    [0.46, 0.54],
    [0.47, 0.47],
    [0.48, 0.4],
    [0.49, 0.34],
    [0.42, 0.55],
    [0.41, 0.48],
    [0.4, 0.41],
    [0.39, 0.35],
  ];
  return pts.map(([x, y]) => ({ x: x + ox, y: y + oy, z: 0 }));
}

describe("hand profile", () => {
  it("measures an open palm", () => {
    const m = measureHand(openPalm());
    expect(m).not.toBeNull();
    expect(m!.fingerOpenness).toBeGreaterThan(1.05);
    expect(isFullySpread(openPalm())).toBe(true);
  });

  it("accepts two raised spread hands", () => {
    const hands = [openPalm(-0.12, 0), openPalm(0.14, 0)];
    expect(isTwoHandSelfiePose(hands)).toBe(true);
    const profile = buildHandProfile(hands);
    expect(profile).not.toBeNull();
    expect(profile!.phoneWidthPerPalmWidth).toBe(PHONE_WIDTH_PER_PALM_WIDTH);
  });

  it("rejects a single hand", () => {
    expect(isTwoHandSelfiePose([openPalm()])).toBe(false);
    expect(selfiePoseStatus([openPalm()]).ok).toBe(false);
  });
});
