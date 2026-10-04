import { describe, expect, it } from "vitest";
import { pixelDiffSq, subjectAlpha } from "./backgroundSubtract";

describe("background subtract", () => {
  it("treats matching pixels as background", () => {
    expect(pixelDiffSq(10, 20, 30, 10, 20, 30)).toBe(0);
    expect(subjectAlpha(0, 28 * 28, 58 * 58)).toBe(0);
  });

  it("treats a large color change as the subject", () => {
    expect(subjectAlpha(80 * 80, 28 * 28, 58 * 58)).toBe(1);
  });

  it("ramps alpha between the two thresholds", () => {
    const mid = subjectAlpha(40 * 40, 28 * 28, 58 * 58);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
  });
});
