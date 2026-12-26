import { describe, expect, it } from "vitest";
import { compositeDevice, DEFAULT_LOOK, roundedRectDistance } from "./composite";
import { mergePhotos, rectify, type Pixels } from "./deviceImage";
import { applyH, fitHomography, insideQuad, isConvexQuad, stretchBetween, type Quad } from "./geometry";
import { fitDevicePlane, frontMask, type DepthMap } from "./occlusion";
import { PlanarTracker, type Gray } from "./planarTracker";
import { lookFromReply, quadFromReply } from "./swapEngine";
import { blendTracks, fpsFromTimes, weakestSpot } from "./trackPlan";
import { muxWebm } from "../export/webmMuxer";

const QUAD: Quad = [
  { x: 90, y: 50 },
  { x: 200, y: 62 },
  { x: 190, y: 200 },
  { x: 80, y: 190 },
];

function solid(width: number, height: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data, width, height };
}

const hash = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Smooth random texture, so sub-pixel motion is well defined. */
function texture(x: number, y: number): number {
  const s = 7;
  const [ix, iy] = [Math.floor(x / s), Math.floor(y / s)];
  const [fx, fy] = [x / s - ix, y / s - iy].map((t) => t * t * (3 - 2 * t));
  const top = hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx;
  const low = hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx;
  return 30 + 200 * (top * (1 - fy) + low * fy);
}

describe("geometry", () => {
  it("recovers a perspective map from four corners", () => {
    const unit: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const h = fitHomography(unit, QUAD)!;
    unit.forEach((p, i) => {
      expect(applyH(h, p).x).toBeCloseTo(QUAD[i].x, 5);
      expect(applyH(h, p).y).toBeCloseTo(QUAD[i].y, 5);
    });
  });

  it("rejects crossed corners", () => {
    expect(isConvexQuad(QUAD)).toBe(true);
    expect(isConvexQuad([QUAD[0], QUAD[2], QUAD[1], QUAD[3]])).toBe(false);
    expect(insideQuad(QUAD, 140, 120)).toBe(true);
    expect(insideQuad(QUAD, 20, 20)).toBe(false);
  });
});

describe("shape check", () => {
  it("flags a portrait phone going onto a landscape tablet", () => {
    const box = (w: number, h: number): Quad => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    expect(stretchBetween(box(70, 150), box(72, 150))).toBeLessThan(1.1);
    expect(stretchBetween(box(70, 150), box(250, 160))).toBeGreaterThan(3);
  });
});

describe("planar tracker", () => {
  it("follows a moving, turning, growing device without drift", () => {
    const W = 320;
    const H = 260;
    const pose = (t: number): Quad => {
      const a = t * 0.006;
      const s = 1 + t * 0.004;
      return QUAD.map((p) => ({
        x: 140 + t * 1.7 + s * ((p.x - 140) * Math.cos(a) - (p.y - 125) * Math.sin(a)),
        y: 125 + t * 0.6 + s * ((p.x - 140) * Math.sin(a) + (p.y - 125) * Math.cos(a)),
      })) as Quad;
    };
    const frame = (t: number): Gray => {
      const back = fitHomography(pose(t), QUAD)!;
      const data = new Float32Array(W * H);
      for (let y = 0; y < H; y += 1)
        for (let x = 0; x < W; x += 1) {
          const p = applyH(back, { x, y });
          // The room behind it does not move.
          data[y * W + x] = insideQuad(QUAD, p.x, p.y) ? texture(p.x, p.y) : texture(x + 900, y + 900);
        }
      return { data, width: W, height: H };
    };
    const tracker = new PlanarTracker(frame(0), QUAD);
    let last = tracker.step(frame(1));
    for (let t = 2; t <= 24; t += 1) last = tracker.step(frame(t));
    const want = pose(24);
    const off = Math.max(...last.quad.map((p, i) => Math.hypot(p.x - want[i].x, p.y - want[i].y)));
    expect(off).toBeLessThan(1.2);
    expect(last.confidence).toBeGreaterThan(0.7);
  });

  it("holds the pose and says so when there is nothing to follow", () => {
    const flat: Gray = { data: new Float32Array(320 * 260).fill(90), width: 320, height: 260 };
    const step = new PlanarTracker(flat, QUAD).step(flat);
    expect(step.confidence).toBe(0);
    expect(step.quad[0].x).toBeCloseTo(QUAD[0].x);
  });
});

/** Tilted device with a finger-shaped bump over its right half. */
function scene() {
  const width = 280;
  const height = 240;
  const frame = solid(width, height, [40, 60, 90]);
  const data = new Uint16Array(width * height);
  const finger = (x: number, y: number) => x > 150 && y > 110 && y < 135;
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const plane = 0.4 + x * 0.0005 + y * 0.0007;
      data[y * width + x] = (plane + (finger(x, y) ? 0.2 : 0)) * 65535;
      if (finger(x, y)) frame.data.set([210, 150, 120, 255], (y * width + x) * 4);
    }
  const depth: DepthMap = { data, width, height, box: { x: 0, y: 0, width, height } };
  return { frame, depth };
}

describe("hand layering", () => {
  it("finds the device plane under a finger", () => {
    const plane = fitDevicePlane(scene().depth, QUAD)!;
    expect(plane[0] * 120 + plane[1] * 90 + plane[2]).toBeCloseTo(0.4 + 0.06 + 0.063, 2);
  });

  it("keeps the finger in front and the glass behind", () => {
    const { frame, depth } = scene();
    const m = frontMask(frame, depth, QUAD)!;
    const at = (x: number, y: number) => m.data[(y - m.y0) * m.width + x - m.x0];
    expect(at(175, 122)).toBeGreaterThan(0.9);
    expect(at(120, 90)).toBeLessThan(0.1);
    expect(at(170, 160)).toBeLessThan(0.1);
  });

  it("draws the new device under the finger only", () => {
    const { frame, depth } = scene();
    const mask = frontMask(frame, depth, QUAD);
    compositeDevice({
      frame,
      texture: solid(110, 140, [0, 255, 0]),
      quad: QUAD,
      previous: null,
      mask,
      maskScale: 1,
      scene: { gain: [1, 1, 1], grain: 0, softness: 0 },
      look: { ...DEFAULT_LOOK, reflections: 0 },
      frameIndex: 0,
    });
    const px = (x: number, y: number) => [...frame.data.slice((y * frame.width + x) * 4, (y * frame.width + x) * 4 + 3)];
    expect(px(120, 90)[1]).toBeGreaterThan(240);
    expect(px(175, 122)[0]).toBeGreaterThan(190);
    expect(px(20, 20)).toEqual([40, 60, 90]);
  });
});

describe("device photos", () => {
  it("flattens a photo and drops moving glare", () => {
    const a = solid(60, 60, [50, 50, 50]);
    const b = solid(60, 60, [50, 50, 50]);
    const c = solid(60, 60, [50, 50, 50]);
    b.data.set([255, 255, 255, 255], (30 * 60 + 30) * 4);
    const q: Quad = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }];
    const flat = [a, b, c].map((p) => rectify(p, q, 60, 60));
    expect(mergePhotos(flat).data[(30 * 60 + 30) * 4]).toBeLessThan(60);
  });

  it("rounds corners", () => {
    expect(roundedRectDistance(0.5, 0.5, 100, 200, 20)).toBeGreaterThan(0);
    expect(roundedRectDistance(50, 100, 100, 200, 20)).toBeLessThan(0);
  });
});

describe("track plan", () => {
  it("reads the frame rate and finds lost stretches", () => {
    expect(fpsFromTimes([0, 0.0417, 0.0834, 0.1251, 0.1668, 0.2085])).toBe(24);
    expect(fpsFromTimes([0])).toBe(30);
    const track = [1, 1, 0.1, 0, 0.2, 1].map((confidence) => ({ quad: QUAD, confidence }));
    expect(weakestSpot(track)).toEqual({ start: 2, end: 5 });
    expect(weakestSpot(track.slice(0, 2))).toBeNull();
  });

  it("hands over from one mark to the next", () => {
    const moved = QUAD.map((p) => ({ x: p.x + 10, y: p.y })) as Quad;
    const mid = blendTracks({ quad: QUAD, confidence: 1 }, { quad: moved, confidence: 1 }, 0.5);
    expect(mid.quad[0].x).toBeCloseTo(QUAD[0].x + 5);
  });
});

describe("phone finder reply", () => {
  const quad = [[0.4, 0.2], [0.6, 0.2], [0.6, 0.8], [0.4, 0.8]];

  it("turns fractions into frame pixels", () => {
    expect(quadFromReply({ found: true, quad }, 1000, 500)?.[2]).toEqual({ x: 600, y: 400 });
  });

  it("refuses unsure, broken and crossed replies", () => {
    expect(quadFromReply({ found: false }, 1000, 500)).toBeNull();
    expect(quadFromReply(null, 1000, 500)).toBeNull();
    expect(quadFromReply({ found: true, quad: quad.slice(1) }, 1000, 500)).toBeNull();
    expect(quadFromReply({ found: true, quad: [["x", 0], ...quad.slice(1)] }, 1000, 500)).toBeNull();
    expect(quadFromReply({ found: true, quad: [quad[0], quad[2], quad[1], quad[3]] }, 1000, 500)).toBeNull();
  });
});

describe("look assistant reply", () => {
  const look = { brightness: 0.8, reflections: 0.5, roundness: 0.1, cover: 0.02 };

  it("keeps the four settings and the reason", () => {
    expect(lookFromReply({ look: { ...look, extra: 1 }, reason: "Darker room." })).toEqual({ look, reason: "Darker room." });
  });

  it("refuses missing or broken settings", () => {
    expect(lookFromReply(null)).toBeNull();
    expect(lookFromReply({ look: { ...look, cover: "wide" } })).toBeNull();
    expect(lookFromReply({ look: { brightness: 1 } })).toBeNull();
  });
});

describe("webm writer", () => {
  it("starts with EBML and holds every frame", () => {
    const frames = [0, 1, 2].map((i) => ({ data: Uint8Array.from([9, 9, i]), timeMs: i * 40, key: i === 0 }));
    const out = muxWebm(frames, { width: 64, height: 48, codec: "V_VP9", durationMs: 120 });
    expect([...out.slice(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    expect(out.filter((v) => v === 0xa3).length).toBeGreaterThanOrEqual(3);
  });
});
