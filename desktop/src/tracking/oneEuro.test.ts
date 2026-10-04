import { describe, expect, it } from "vitest";
import { OneEuroFilter, unwrapAngle } from "./oneEuro";

describe("one euro filter", () => {
  it("passes the first sample through", () => {
    const f = new OneEuroFilter(1, 0.007);
    expect(f.filter(0.4, 0)).toBeCloseTo(0.4, 5);
  });

  it("damps a one-frame spike", () => {
    const f = new OneEuroFilter(1, 0.007);
    f.filter(0.5, 0);
    f.filter(0.5, 16);
    const spiked = f.filter(0.9, 32);
    expect(spiked).toBeLessThan(0.75);
    expect(spiked).toBeGreaterThan(0.5);
  });

  it("unwraps rotation across the ±π seam", () => {
    expect(unwrapAngle(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(Math.PI + 0.1, 5);
  });
});
