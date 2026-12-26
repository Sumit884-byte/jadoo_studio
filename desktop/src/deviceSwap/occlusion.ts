import { boxBlur, clamp, colorBin, ColorModel, guidedFilter, logit, smoothstep } from "../tracking/edgeMatte";
import { insideQuad, inflateQuad, quadBounds, quadSize, solve, type Quad } from "./geometry";

export interface DepthMap {
  data: Uint16Array;
  width: number;
  height: number;
  /** Where the map sits in the frame, in frame pixels. */
  box: { x: number; y: number; width: number; height: number };
}

export interface FrameImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** 0..1 "in front of the device", covering a box of the working frame. */
export interface FrontMask {
  data: Float32Array;
  x0: number;
  y0: number;
  width: number;
  height: number;
}

export function sampleDepth(d: DepthMap, x: number, y: number): number {
  const u = clamp(((x - d.box.x) / d.box.width) * d.width - 0.5, 0, d.width - 1.001);
  const v = clamp(((y - d.box.y) / d.box.height) * d.height - 0.5, 0, d.height - 1.001);
  const i = (v | 0) * d.width + (u | 0);
  const fx = u % 1;
  const fy = v % 1;
  return (
    ((d.data[i] * (1 - fx) + d.data[i + 1] * fx) * (1 - fy) +
      (d.data[i + d.width] * (1 - fx) + d.data[i + d.width + 1] * fx) * fy) /
    65535
  );
}

/**
 * A flat surface is exactly linear in inverse depth, so the device is one plane.
 * Hands only ever sit nearer than it: the fit drops near points harder than far ones.
 */
export function fitDevicePlane(depth: DepthMap, quad: Quad): [number, number, number] | null {
  const inner = inflateQuad(quad, 0.92);
  const b = quadBounds(inner, 1e6, 1e6);
  const step = Math.max(2, Math.sqrt(((b.x1 - b.x0) * (b.y1 - b.y0)) / 1500));
  const pts: [number, number, number][] = [];
  for (let y = b.y0; y < b.y1; y += step)
    for (let x = b.x0; x < b.x1; x += step) {
      const inMap = x >= depth.box.x && y >= depth.box.y && x < depth.box.x + depth.box.width && y < depth.box.y + depth.box.height;
      if (inMap && insideQuad(inner, x, y)) pts.push([x, y, sampleDepth(depth, x, y)]);
    }
  if (pts.length < 30) return null;
  let use = pts;
  let plane: [number, number, number] | null = null;
  for (let round = 0; round < 14; round += 1) {
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const r = [0, 0, 0];
    for (const [x, y, z] of use) {
      const row = [x / 1000, y / 1000, 1];
      for (let i = 0; i < 3; i += 1) {
        r[i] += row[i] * z;
        for (let j = 0; j < 3; j += 1) m[i][j] += row[i] * row[j];
      }
    }
    const s = solve(m, r);
    if (!s) return plane;
    plane = [s[0] / 1000, s[1] / 1000, s[2]];
    const [a, c, k] = plane;
    const res = use.map(([x, y, z]) => Math.abs(z - (a * x + c * y + k))).sort((p, q) => p - q);
    const limit = Math.max(0.006, res[res.length >> 1] * 2.2);
    const kept = pts.filter(([x, y, z]) => {
      const e = z - (a * x + c * y + k);
      return e < limit && e > -limit * 2.5;
    });
    if (kept.length < 30) break;
    use = kept;
  }
  return plane;
}

/**
 * Depth says roughly what is in front of the device; the picture says exactly where it ends.
 * Colors are learned per frame from the pixels depth is sure about, so this is not skin-only:
 * sleeves, gloves and a stylus count too.
 */
export function frontMask(frame: FrameImage, depth: DepthMap, quad: Quad): FrontMask | null {
  const plane = fitDevicePlane(depth, quad);
  if (!plane) return null;
  const size = quadSize(quad);
  const reach = Math.max(4, Math.round(Math.min(size.width, size.height) * 0.05));
  const outer = inflateQuad(quad, 1.06);
  const box = quadBounds(outer, frame.width, frame.height, 2);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w < 8 || h < 8) return null;
  const n = w * h;
  const rel = new Float32Array(n);
  const sure = new Float32Array(n);
  const guide = new Float32Array(n);
  const bin = new Uint16Array(n);
  const colors = new ColorModel();
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const fx = x + box.x0;
      const fy = y + box.y0;
      rel[i] = sampleDepth(depth, fx, fy) - (plane[0] * fx + plane[1] * fy + plane[2]);
      const p = (fy * frame.width + fx) * 4;
      const r = frame.data[p];
      const g = frame.data[p + 1];
      const b = frame.data[p + 2];
      guide[i] = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      bin[i] = colorBin(r, g, b);
      if (rel[i] > 0.075) {
        sure[i] = 1;
        colors.addFront(bin[i]);
      } else if (rel[i] < 0.02 && insideQuad(quad, fx, fy)) {
        colors.addBack(bin[i]);
      }
    }
  const out = new Float32Array(n);
  if (colors.frontCount < 25) return { data: out, x0: box.x0, y0: box.y0, width: w, height: h };
  const near = boxBlur(sure, w, h, reach);
  for (let i = 0; i < n; i += 1) {
    if (near[i] <= 1e-4) continue;
    const color = clamp(colors.probability(bin[i]), 0.04, 0.96);
    const deep = clamp(smoothstep(0.012, 0.085, rel[i]), 0.06, 0.985);
    out[i] = 1 / (1 + Math.exp(-(logit(color) * 0.9 + logit(deep))));
  }
  const calm = boxBlur(out, w, h, 1);
  const snapped = guidedFilter(guide, calm, w, h, Math.max(2, Math.round(reach / 4)), 0.0012);
  for (let i = 0; i < n; i += 1) out[i] = smoothstep(0.32, 0.68, snapped[i]);
  return { data: out, x0: box.x0, y0: box.y0, width: w, height: h };
}
