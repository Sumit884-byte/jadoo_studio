import { describe, expect, it } from "vitest";
import { exportOptions } from "../core/exportPresets";
import { planFraming } from "./framing";
import { muxMp4, type Mp4Sample } from "./mp4Muxer";
import { gaussian, median5 } from "./smoothPath";

/** Walks boxes by path, e.g. "moov/trak/mdia", and returns the body. */
function find(file: Uint8Array, path: string): DataView | null {
  let view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (const name of path.split("/")) {
    let at = 0;
    let hit: DataView | null = null;
    while (at + 8 <= view.byteLength) {
      const size = view.getUint32(at);
      const type = String.fromCharCode(...[4, 5, 6, 7].map((k) => view.getUint8(at + k)));
      if (type === name) {
        hit = new DataView(view.buffer, view.byteOffset + at + 8, size - 8);
        break;
      }
      at += size;
    }
    if (!hit) return null;
    view = hit;
  }
  return view;
}

const sample = (frame: number, size: number, key = false): Mp4Sample => ({ frame, key, data: new Uint8Array(size).fill(frame + 1) });
const options = { width: 1280, height: 720, fps: 30, description: Uint8Array.of(1, 100, 0, 40) };
const STBL = "moov/trak/mdia/minf/stbl";

describe("mp4 writer", () => {
  it("lists every frame and points at its bytes", () => {
    const file = muxMp4([sample(0, 9, true), sample(1, 5), sample(2, 7), sample(3, 4, true)], options);
    const sizes = find(file, `${STBL}/stsz`)!;
    expect(sizes.getUint32(8)).toBe(4);
    expect([12, 16, 20, 24].map((o) => sizes.getUint32(o))).toEqual([9, 5, 7, 4]);
    const start = find(file, `${STBL}/stco`)!.getUint32(8);
    expect([...file.slice(start, start + 10)]).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
    expect(start + 25).toBe(file.length);
    const keys = find(file, `${STBL}/stss`)!;
    expect([keys.getUint32(4), keys.getUint32(8), keys.getUint32(12)]).toEqual([2, 1, 4]);
    const mdhd = find(file, "moov/trak/mdia/mdhd")!;
    expect(mdhd.getUint32(16) / mdhd.getUint32(12)).toBeCloseTo(4 / 30);
    expect(find(file, `${STBL}/ctts`)).toBeNull();
  });

  it("puts frames the encoder reordered back in viewing order", () => {
    const order = [0, 3, 1, 2, 6, 4, 5];
    const file = muxMp4(order.map((f, i) => sample(f, 3, i === 0)), options);
    const ctts = find(file, `${STBL}/ctts`)!;
    const offsets: number[] = [];
    for (let r = 0; r < ctts.getUint32(4); r += 1)
      for (let n = 0; n < ctts.getUint32(8 + r * 8); n += 1) offsets.push(ctts.getUint32(12 + r * 8));
    const delay = find(file, "moov/trak/edts/elst")!.getUint32(12);
    expect(offsets.every((o) => o < 0x7fffffff)).toBe(true);
    expect(offsets.map((o, i) => (i * 1000 + o - delay) / 1000)).toEqual(order);
  });
});

describe("framing", () => {
  const sweep = Array.from({ length: 90 }, (_, i) => ({ x: i * 14, y: 360 }));

  it("never enlarges a normal export", () => {
    const f = planFraming("mp4_1080p", 1280, 720, sweep, 30);
    expect([f.width, f.height, f.enlarged]).toEqual([1280, 720, 1]);
    const tall = planFraming("mp4_1080p", 1440, 1920, sweep, 30);
    expect([tall.width, tall.height]).toEqual([1080, 1440]);
  });

  it("keeps the vertical crop in the frame while following the phone", () => {
    const f = planFraming("mp4_vertical_9_16", 1280, 720, sweep, 30);
    expect([f.width, f.height, f.cropWidth, f.cropHeight]).toEqual([1080, 1920, 405, 720]);
    expect(f.enlarged).toBeCloseTo(1080 / 405);
    for (const c of f.crops) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + f.cropWidth).toBeLessThanOrEqual(1280);
      expect(c.y).toBe(0);
    }
    const middle = f.crops[45].x + f.cropWidth / 2;
    expect(Math.abs(middle - sweep[45].x)).toBeLessThan(30);
    const steps = f.crops.slice(1).map((c, i) => Math.abs(c.x - f.crops[i].x));
    expect(Math.max(...steps)).toBeLessThan(15);
  });

  it("stays put when there is no phone, and fits a video that is already tall", () => {
    const none = planFraming("mp4_vertical_9_16", 1280, 720, [null, null], 30);
    expect(none.crops[1].x).toBeCloseTo((1280 - 405) / 2);
    const tall = planFraming("mp4_vertical_9_16", 1080, 1920, [null], 30);
    expect([tall.cropWidth, tall.cropHeight, tall.enlarged]).toEqual([1080, 1920, 1]);
  });
});

describe("smoothing", () => {
  it("does not trail behind steady motion, even at the ends", () => {
    const line = Array.from({ length: 40 }, (_, i) => i * 3);
    gaussian(median5(line), 4).forEach((v, i) => expect(v).toBeCloseTo(i * 3, 5));
  });
});

it("offers only the formats that work", () => {
  expect(exportOptions().filter((o) => !o.disabled).map((o) => o.id)).toEqual(["mp4_1080p", "mp4_vertical_9_16"]);
});
