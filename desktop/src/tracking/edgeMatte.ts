import type { SkinMask } from "./skinMask";

/** Edge tools shared by the live finger overlay, the final phone render and Replace device. */

export const BINS = 16;

export function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function logit(p: number): number {
  return Math.log(p / (1 - p));
}

export function colorBin(r: number, g: number, b: number): number {
  return ((r >> 4) * BINS + (g >> 4)) * BINS + (b >> 4);
}

export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y += 1) {
    let sum = 0;
    for (let x = -r; x < w; x += 1) {
      if (x + r < w) sum += src[y * w + x + r];
      if (x - r - 1 >= 0) sum -= src[y * w + x - r - 1];
      if (x >= 0) tmp[y * w + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  for (let x = 0; x < w; x += 1) {
    let sum = 0;
    for (let y = -r; y < h; y += 1) {
      if (y + r < h) sum += tmp[(y + r) * w + x];
      if (y - r - 1 >= 0) sum -= tmp[(y - r - 1) * w + x];
      if (y >= 0) out[y * w + x] = sum / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1);
    }
  }
  return out;
}

/** Snaps a soft mask to the edges of the picture (He et al. guided filter). */
export function guidedFilter(guide: Float32Array, mask: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const mul = (a: Float32Array, b: Float32Array) => a.map((v, i) => v * b[i]);
  const mg = boxBlur(guide, w, h, r);
  const mm = boxBlur(mask, w, h, r);
  const gg = boxBlur(mul(guide, guide), w, h, r);
  const gm = boxBlur(mul(guide, mask), w, h, r);
  const a = new Float32Array(guide.length);
  const b = new Float32Array(guide.length);
  for (let i = 0; i < a.length; i += 1) {
    a[i] = (gm[i] - mg[i] * mm[i]) / (gg[i] - mg[i] * mg[i] + eps);
    b[i] = mm[i] - a[i] * mg[i];
  }
  const ma = boxBlur(a, w, h, r);
  const mb = boxBlur(b, w, h, r);
  return guide.map((g, i) => ma[i] * g + mb[i]);
}

function blurHistogram(h: Float32Array): Float32Array {
  const out = new Float32Array(h.length);
  const at = (r: number, g: number, b: number) => (r * BINS + g) * BINS + b;
  for (let r = 0; r < BINS; r += 1)
    for (let g = 0; g < BINS; g += 1)
      for (let b = 0; b < BINS; b += 1) {
        const v = h[at(r, g, b)];
        if (!v) continue;
        for (let i = -1; i <= 1; i += 1)
          for (let j = -1; j <= 1; j += 1)
            for (let k = -1; k <= 1; k += 1) {
              const x = r + i;
              const y = g + j;
              const z = b + k;
              if (x < 0 || y < 0 || z < 0 || x >= BINS || y >= BINS || z >= BINS) continue;
              out[at(x, y, z)] += v * (i || j || k ? 0.25 : 1);
            }
      }
  return out;
}

/** Chance that a color belongs to the front, learned from sure pixels of this frame. */
export class ColorModel {
  private readonly front = new Float32Array(BINS ** 3);
  private readonly back = new Float32Array(BINS ** 3);
  private readyFront: Float32Array | null = null;
  private readyBack: Float32Array | null = null;
  frontCount = 0;
  backCount = 0;

  /** Keep a share of what earlier frames taught, before adding this one. */
  fade(keep: number): void {
    for (let i = 0; i < this.front.length; i += 1) {
      this.front[i] *= keep;
      this.back[i] *= keep;
    }
    this.frontCount *= keep;
    this.backCount *= keep;
    this.readyFront = null;
    this.readyBack = null;
  }

  addFront(bin: number): void {
    this.front[bin] += 1;
    this.frontCount += 1;
  }

  addBack(bin: number): void {
    this.back[bin] += 1;
    this.backCount += 1;
  }

  probability(bin: number): number {
    this.readyFront ??= blurHistogram(this.front);
    this.readyBack ??= blurHistogram(this.back);
    const f = (this.readyFront[bin] + 0.5) / (this.frontCount + 50);
    const b = (this.readyBack[bin] + 0.5) / (this.backCount + 50);
    return f / (f + b);
  }
}

export interface FingerShape {
  /** Joint positions in box pixels, base to tip. */
  points: { x: number; y: number }[];
  /** Half-width at each joint, in box pixels. */
  radii: number[];
  /** 0..1, for easing a finger in and out. */
  weight: number;
}

export interface FingerMatteInput {
  /** RGBA of the box around the phone. */
  image: { data: Uint8ClampedArray; width: number; height: number };
  fingers: FingerShape[];
  /** Person cutout at a box pixel, 0..1, or null when no segmenter has answered yet. */
  personAt: ((x: number, y: number) => number) | null;
  /** Colors learned so far. Pass the same one each frame: a cutout that slips for a moment is then overruled. */
  colors?: ColorModel;
}

const COLOR_MEMORY = 0.92;

/** Bilinear read of a cutout at 0..1 frame coordinates. */
export function sampleMask(mask: SkinMask, u: number, v: number): number {
  const box = mask.box ?? { x: 0, y: 0, width: 1, height: 1 };
  const x = clamp(((u - box.x) / box.width) * mask.width - 0.5, 0, mask.width - 1.001);
  const y = clamp(((v - box.y) / box.height) * mask.height - 0.5, 0, mask.height - 1.001);
  const i = (y | 0) * mask.width + (x | 0);
  const fx = x % 1;
  const fy = y % 1;
  const d = mask.data;
  return (
    (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + mask.width] * (1 - fx) + d[i + mask.width + 1] * fx) * fy
  );
}

/** Distance to the finger's bones divided by its half-width there: 1 = the expected skin edge. */
export function fingerDistance(x: number, y: number, finger: FingerShape): number {
  let best = Infinity;
  const { points, radii } = finger;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const dx = points[i + 1].x - a.x;
    const dy = points[i + 1].y - a.y;
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy + 1e-6), 0, 1);
    const r = radii[i] * (1 - t) + radii[i + 1] * t;
    best = Math.min(best, Math.hypot(x - a.x - dx * t, y - a.y - dy * t) / Math.max(r, 0.5));
  }
  return best;
}

/**
 * Soft alpha for the fingers in front of the phone. The bones say where to look, the person
 * cutout and this frame's own colors say what is finger, the picture's edges say where it ends.
 */
export function fingerMatte({ image, fingers, personAt, colors }: FingerMatteInput): Float32Array {
  const { data, width: w, height: h } = image;
  const n = w * h;
  const out = new Float32Array(n);
  if (fingers.length === 0 || n === 0) return out;
  const guide = new Float32Array(n);
  const shape = new Float32Array(n).fill(9);
  const person = new Float32Array(n);
  const weight = new Float32Array(n);
  const bins = new Uint16Array(n);
  const model = colors ?? new ColorModel();
  model.fade(COLOR_MEMORY);
  let reach = 2;
  for (const f of fingers) reach = Math.max(reach, ...f.radii);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const p = i * 4;
      guide[i] = (0.3 * data[p] + 0.59 * data[p + 1] + 0.11 * data[p + 2]) / 255;
      bins[i] = colorBin(data[p], data[p + 1], data[p + 2]);
      for (const f of fingers) {
        const d = fingerDistance(x + 0.5, y + 0.5, f);
        if (d < shape[i]) {
          shape[i] = d;
          weight[i] = f.weight;
        }
      }
      person[i] = personAt ? personAt(x + 0.5, y + 0.5) : 0.5;
      if (shape[i] < 0.55 && person[i] > 0.4) model.addFront(bins[i]);
      else if (shape[i] > 1.2 && person[i] < 0.12) model.addBack(bins[i]);
    }
  const useColor = model.frontCount > 20 && model.backCount > 20;
  for (let i = 0; i < n; i += 1) {
    if (shape[i] > 1.6) continue;
    const near = clamp(1 - smoothstep(0.8, 1.5, shape[i]), 0.02, 0.98);
    const cut = clamp(person[i], 0.03, 0.97);
    const color = useColor ? clamp(model.probability(bins[i]), 0.05, 0.95) : 0.5;
    const score = logit(near) + logit(cut) * (personAt ? 0.9 : 0) + logit(color) * 1.6;
    out[i] = 1 / (1 + Math.exp(-score));
  }
  const snapped = guidedFilter(guide, boxBlur(out, w, h, 1), w, h, Math.max(2, Math.round(reach * 0.22)), 0.0008);
  // Slightly inside the found edge: a rim of background is far easier to see than a thinner finger.
  for (let i = 0; i < n; i += 1) out[i] = shape[i] > 1.7 ? 0 : smoothstep(0.4, 0.82, snapped[i]) * weight[i];
  return out;
}

/** How much the fingers darken the glass next to them, 0..1. `radius` in box pixels. */
export function contactShadow(matte: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const soft = boxBlur(boxBlur(matte, w, h, r), w, h, r);
  const drop = Math.round(radius * 0.7);
  const out = new Float32Array(matte.length);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) out[y * w + x] = Math.min(1, 1.3 * soft[Math.max(0, y - drop) * w + x]);
  return out;
}
