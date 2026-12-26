import { describe, expect, it } from "vitest";
import { ColorModel, contactShadow, fingerMatte } from "../tracking/edgeMatte";
import { handBox } from "../tracking/handBox";
import type { PhoneAnchor } from "../tracking/phoneAnchor";
import { ALL_FINGERS, planFrontFingers, type FingerEvidence } from "./fingerOrder";
import { shutterPoses, smoothPoses } from "./posePath";

const anchor = (x: number, more: Partial<PhoneAnchor> = {}): PhoneAnchor => ({
  x,
  y: 0.5,
  rotationRad: 0,
  scale: 0.1,
  pitchRad: 0,
  rollRad: 0,
  ...more,
});

describe("pose path", () => {
  it("removes jitter without lagging behind the hand", () => {
    const raw = Array.from({ length: 60 }, (_, i) => anchor(0.2 + i * 0.008 + (i % 2 ? 0.003 : -0.003)));
    const path = smoothPoses(raw, 30);
    for (let i = 5; i < 55; i += 1) expect(Math.abs(path[i]!.anchor.x - (0.2 + i * 0.008))).toBeLessThan(0.0015);
  });

  it("bridges a short miss, hides a real one, and drops a blip", () => {
    const raw = Array.from({ length: 120 }, (_, i) => {
      if (i >= 20 && i < 23) return null;
      if (i < 50) return anchor(0.4);
      return i === 90 ? anchor(0.4) : null;
    });
    const path = smoothPoses(raw, 30);
    expect(path[21]?.anchor.x).toBeCloseTo(0.4);
    expect(path[60]).toBeNull();
    expect(path[90]).toBeNull();
    expect(path[0]!.opacity).toBe(1);
    expect(path[49]!.opacity).toBeLessThan(0.5);
  });

  it("keeps the phone through a relaxed grip but needs a firm one to start", () => {
    const raw = Array.from({ length: 60 }, () => anchor(0.4));
    const path = smoothPoses(raw, 30, raw.map((_, i) => i < 20 || i > 45));
    expect(path.every((p) => p?.opacity === 1)).toBe(true);
    expect(smoothPoses(raw, 30, raw.map(() => false)).every((p) => p === null)).toBe(true);
  });

  it("lets the phone leave with the hand", () => {
    const raw = Array.from({ length: 60 }, (_, i) => (i >= 25 && i < 37 ? null : anchor(0.4)));
    const path = smoothPoses(raw, 30);
    expect(path.slice(25, 37).every((p) => p === null)).toBe(true);
  });

  it("turns the short way across half a turn", () => {
    const raw = Array.from({ length: 30 }, (_, i) => {
      const a = 3 + i * 0.02;
      return anchor(0.4, { rotationRad: Math.atan2(Math.sin(a), Math.cos(a)) });
    });
    expect(Math.cos(smoothPoses(raw, 30)[15]!.anchor.rotationRad - 3.3)).toBeGreaterThan(0.999);
  });

  it("blurs only a phone that moves", () => {
    const still = smoothPoses(Array.from({ length: 20 }, () => anchor(0.4)), 30);
    const fast = smoothPoses(Array.from({ length: 20 }, (_, i) => anchor(0.2 + i * 0.02)), 30);
    expect(shutterPoses(still, 10, 1280)).toHaveLength(1);
    const poses = shutterPoses(fast, 10, 1280);
    expect(poses.length).toBeGreaterThan(3);
    expect(poses.reduce((n, p) => n + p.x, 0) / poses.length).toBeCloseTo(fast[10]!.anchor.x, 4);
  });
});

describe("finger order", () => {
  const frames = (n: number, make: (i: number) => FingerEvidence | null) => Array.from({ length: n }, (_, i) => make(i));

  it("keeps the thumb in front through single-frame misses", () => {
    const plan = planFrontFingers(frames(40, (i) => ({ rule: [i % 9 !== 4, false], near: null })), 30);
    for (const w of plan) expect(w![0]).toBeGreaterThan(0.95);
    expect(plan.every((w) => w!.slice(1).every((v) => v === 0))).toBe(true);
  });

  it("does not let depth take the thumb away", () => {
    const plan = planFrontFingers(frames(20, () => ({ rule: [true, true], near: [-1, -1, -1] })), 30);
    expect(plan[10]).toEqual(ALL_FINGERS.map((_, f) => (f < 2 ? 1 : 0)));
  });

  it("brings the index finger forward only when it is clearly nearer, without flicker", () => {
    const noisy = planFrontFingers(frames(60, (i) => ({ rule: [true, false], near: [0.075 + (i % 2 ? 0.06 : -0.06), 0, 0] })), 30);
    expect(new Set(noisy.map((w) => w![2])).size).toBe(1);
    const near = planFrontFingers(frames(60, () => ({ rule: [true, false], near: [0.2, 0, 0] })), 30);
    expect(near[30]![2]).toBe(1);
  });
});

describe("finger edges", () => {
  it("rejects wall beside the finger and keeps the finger", () => {
    const width = 80;
    const height = 60;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const finger = Math.abs(y - 30) < 8;
        data.set(finger ? [150, 90, 70, 255] : [240, 195, 180, 255], (y * width + x) * 4);
      }
    const matte = fingerMatte({
      image: { data, width, height },
      // Tracked a little high and a little wide, as it often is.
      fingers: [{ points: [{ x: 0, y: 27 }, { x: 80, y: 27 }], radii: [10, 10], weight: 1 }],
      personAt: (_, y) => (Math.abs(y - 30) < 9 ? 0.95 : 0.05),
    });
    const at = (x: number, y: number) => matte[y * width + x];
    expect(at(40, 30)).toBeGreaterThan(0.95);
    expect(at(40, 25)).toBeGreaterThan(0.9);
    expect(at(40, 18)).toBeLessThan(0.05);
    expect(at(40, 45)).toBe(0);
    const shade = contactShadow(matte, width, height, 4);
    expect(shade[40 * width + 40]).toBeGreaterThan(shade[52 * width + 40]);
  });

  it("overrules a cutout that slips for one frame", () => {
    const width = 80;
    const height = 60;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      const finger = Math.abs(((i / width) | 0) - 30) < 8;
      data.set(finger ? [150, 90, 70, 255] : [240, 195, 180, 255], i * 4);
    }
    const colors = new ColorModel();
    const run = (personAt: (x: number, y: number) => number) =>
      fingerMatte({
        image: { data, width, height },
        fingers: [{ points: [{ x: 0, y: 28 }, { x: 80, y: 28 }], radii: [10, 10], weight: 1 }],
        personAt,
        colors,
      });
    for (let i = 0; i < 5; i += 1) run((_, y) => (Math.abs(y - 30) < 9 ? 0.98 : 0.02));
    const slipped = run(() => 0.98);
    // Just past the tracked width, where the wall patch used to be.
    expect(slipped[16 * width + 40]).toBeLessThan(0.05);
    expect(slipped[30 * width + 40]).toBeGreaterThan(0.95);
    const alone = fingerMatte({
      image: { data, width, height },
      fingers: [{ points: [{ x: 0, y: 28 }, { x: 80, y: 28 }], radii: [10, 10], weight: 1 }],
      personAt: () => 0.98,
    });
    expect(alone[16 * width + 40]).toBeGreaterThan(0.5);
  });

  it("looks for the hand only around the hand and phone", () => {
    const hand = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.005, y: 0.4 + i * 0.01, z: 0 }));
    const box = handBox(hand, anchor(0.35), 16 / 9);
    expect(box.x).toBeLessThan(0.3);
    expect(box.x + box.width).toBeLessThan(0.6);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(1);
  });
});
