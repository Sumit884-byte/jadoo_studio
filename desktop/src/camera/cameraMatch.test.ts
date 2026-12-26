import { describe, expect, it } from "vitest";
import { analyzeCameraLook, edgeSigmas, estimateGrain, lookOnScreen } from "./cameraMatch";

const N = 64;

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function gaussian(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
}

function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return Math.sign(x) * (1 - poly * Math.exp(-x * x));
}

function plane(at: (x: number, y: number) => number): Float32Array {
  return Float32Array.from({ length: N * N }, (_, i) => at(i % N, Math.floor(i / N)));
}

function rgba(luma: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(luma.length * 4);
  luma.forEach((v, i) => out.set([v * 255, v * 255, v * 255, 255], i * 4));
  return out;
}

const median = (v: number[]) => v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)];

describe("camera look", () => {
  it("recovers the noise level, even over a lighting gradient", () => {
    for (const sigma of [0.01, 0.03]) {
      const rand = rng(7);
      const noisy = plane((x) => 0.35 + (x / N) * 0.2 + gaussian(rand) * sigma);
      const grain = estimateGrain(noisy, N, N);
      expect(grain).toBeGreaterThan(sigma * 0.8);
      expect(grain).toBeLessThan(sigma * 1.2);
    }
  });

  it("adds no grain to a clean gradient", () => {
    expect(estimateGrain(plane((x) => 0.2 + (x / N) * 0.5), N, N)).toBeLessThan(0.001);
  });

  it("recovers the blur of an edge", () => {
    for (const sigma of [1, 2]) {
      const edge = plane((x) => 0.5 + 0.3 * erf((x - 31.5) / (sigma * Math.SQRT2)));
      expect(median(edgeSigmas(edge, N, N))).toBeCloseTo(sigma, 0);
    }
  });

  it("does not guess softness without a real edge, and limits the black lift", () => {
    const bright = rgba(plane(() => 0.6));
    const look = analyzeCameraLook([bright], N, bright);
    expect(look.softness).toBe(0);
    expect(look.grain).toBeLessThan(0.001);
    expect(look.black).toBeLessThanOrEqual(0.04);
  });

  it("finds the black level elsewhere in the frame when the hand area is bright", () => {
    const frame = rgba(plane((x) => (x < 8 ? 0.02 : 0.6)));
    expect(analyzeCameraLook([rgba(plane(() => 0.6))], N, frame).black).toBeCloseTo(0.02, 2);
  });

  it("averages grain when the video is shrunk and coarsens it when enlarged", () => {
    const look = { grain: 0.02, softness: 1, black: 0 };
    expect(lookOnScreen(look, 0.5)).toMatchObject({ grain: 0.01, grainSize: 1 });
    expect(lookOnScreen(look, 2)).toMatchObject({ grain: 0.02, grainSize: 2 });
    expect(lookOnScreen(look, 2).blur).toBeGreaterThan(lookOnScreen(look, 1).blur);
    expect(lookOnScreen({ ...look, softness: 0 }, 1).blur).toBe(0);
  });
});
