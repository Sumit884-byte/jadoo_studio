import { applyH, fitHomography, IDENTITY, insideQuad, isConvexQuad, mapQuad, multiply, quadBounds, type Mat3, type Pt, type Quad } from "./geometry";

export interface Gray {
  data: Float32Array;
  width: number;
  height: number;
}

const LEVELS = 4;
const RADIUS = 7;
const ITERATIONS = 12;
const MAX_POINTS = 140;
const MIN_INLIERS = 10;
const INLIER_PX = 1.3;

export function toGray(image: { data: ArrayLike<number>; width: number; height: number }): Gray {
  const { width, height } = image;
  const data = new Float32Array(width * height);
  for (let i = 0, p = 0; p < data.length; i += 4, p += 1) {
    data[p] = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
  }
  return { data, width, height };
}

function half(src: Gray): Gray {
  const width = src.width >> 1;
  const height = src.height >> 1;
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const i = y * 2 * src.width + x * 2;
      data[y * width + x] = (src.data[i] + src.data[i + 1] + src.data[i + src.width] + src.data[i + src.width + 1]) / 4;
    }
  return { data, width, height };
}

export function buildPyramid(gray: Gray): Gray[] {
  const out = [gray];
  while (out.length < LEVELS && Math.min(out[out.length - 1].width, out[out.length - 1].height) > 64) {
    out.push(half(out[out.length - 1]));
  }
  return out;
}

function sample(g: Gray, x: number, y: number): number {
  const cx = x < 0 ? 0 : x > g.width - 1.001 ? g.width - 1.001 : x;
  const cy = y < 0 ? 0 : y > g.height - 1.001 ? g.height - 1.001 : y;
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const i = y0 * g.width + x0;
  const d = g.data;
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + g.width] * (1 - fx) + d[i + g.width + 1] * fx) * fy;
}

/** Shi–Tomasi corners, spread over a grid so one busy icon cannot own the track. */
export function findCorners(g: Gray, accept: (x: number, y: number) => boolean, box = { x0: 0, y0: 0, x1: g.width, y1: g.height }): Pt[] {
  const spacing = Math.max(6, Math.sqrt(((box.x1 - box.x0) * (box.y1 - box.y0)) / 500));
  const best = new Map<number, Pt & { score: number }>();
  const r = 3;
  const { data, width } = g;
  for (let y = Math.max(box.y0, r + 2); y < Math.min(box.y1, g.height - r - 2); y += 2)
    for (let x = Math.max(box.x0, r + 2); x < Math.min(box.x1, g.width - r - 2); x += 2) {
      if (!accept(x, y)) continue;
      let xx = 0;
      let yy = 0;
      let xy = 0;
      for (let j = -r; j <= r; j += 1)
        for (let i = -r; i <= r; i += 1) {
          const p = (y + j) * width + x + i;
          const gx = (data[p + 1] - data[p - 1]) / 2;
          const gy = (data[p + width] - data[p - width]) / 2;
          xx += gx * gx;
          yy += gy * gy;
          xy += gx * gy;
        }
      const score = (xx + yy) / 2 - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
      if (score < 40) continue;
      const cell = Math.floor(y / spacing) * 10000 + Math.floor(x / spacing);
      const old = best.get(cell);
      if (!old || score > old.score) best.set(cell, { x, y, score });
    }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, MAX_POINTS).map(({ x, y }) => ({ x, y }));
}

/** Pyramidal Lucas–Kanade for one point. */
export function flowPoint(from: Gray[], to: Gray[], p: Pt, guess: Pt = p): Pt | null {
  const levels = Math.min(from.length, to.length);
  const n = (RADIUS * 2 + 1) ** 2;
  const tpl = new Float32Array(n);
  const dx = new Float32Array(n);
  const dy = new Float32Array(n);
  let vx = (guess.x - p.x) / 2 ** levels;
  let vy = (guess.y - p.y) / 2 ** levels;
  for (let level = levels - 1; level >= 0; level -= 1) {
    const a = from[level];
    const b = to[level];
    const px = p.x / 2 ** level;
    const py = p.y / 2 ** level;
    vx *= 2;
    vy *= 2;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (let j = -RADIUS, k = 0; j <= RADIUS; j += 1)
      for (let i = -RADIUS; i <= RADIUS; i += 1, k += 1) {
        const x = px + i;
        const y = py + j;
        tpl[k] = sample(a, x, y);
        dx[k] = (sample(a, x + 1, y) - sample(a, x - 1, y)) / 2;
        dy[k] = (sample(a, x, y + 1) - sample(a, x, y - 1)) / 2;
        xx += dx[k] * dx[k];
        yy += dy[k] * dy[k];
        xy += dx[k] * dy[k];
      }
    const det = xx * yy - xy * xy;
    if (det < 1e-3) {
      if (level === 0) return null;
      continue;
    }
    for (let it = 0; it < ITERATIONS; it += 1) {
      let ex = 0;
      let ey = 0;
      for (let j = -RADIUS, k = 0; j <= RADIUS; j += 1)
        for (let i = -RADIUS; i <= RADIUS; i += 1, k += 1) {
          const diff = tpl[k] - sample(b, px + vx + i, py + vy + j);
          ex += diff * dx[k];
          ey += diff * dy[k];
        }
      const sx = (yy * ex - xy * ey) / det;
      const sy = (xx * ey - xy * ex) / det;
      vx += sx;
      vy += sy;
      if (sx * sx + sy * sy < 4e-4) break;
    }
  }
  const out = { x: p.x + vx, y: p.y + vy };
  if (!Number.isFinite(out.x) || out.x < 0 || out.y < 0 || out.x >= to[0].width || out.y >= to[0].height) return null;
  return out;
}

/** Fixed seed: the same take must track the same way twice. */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function ransacHomography(src: Pt[], dst: Pt[], threshold = INLIER_PX): { h: Mat3; inliers: number } | null {
  if (src.length < MIN_INLIERS) return null;
  const rand = lcg(7);
  const err = (h: Mat3, i: number) => {
    const p = applyH(h, src[i]);
    return Math.hypot(p.x - dst[i].x, p.y - dst[i].y);
  };
  let best: number[] = [];
  for (let t = 0; t < 250; t += 1) {
    const pick = new Set<number>();
    while (pick.size < 4) pick.add(Math.floor(rand() * src.length));
    const idx = [...pick];
    const h = fitHomography(idx.map((i) => src[i]), idx.map((i) => dst[i]));
    if (!h) continue;
    const ok: number[] = [];
    for (let i = 0; i < src.length; i += 1) if (err(h, i) < threshold) ok.push(i);
    if (ok.length > best.length) best = ok;
    if (best.length > src.length * 0.95) break;
  }
  for (let round = 0; round < 3 && best.length >= MIN_INLIERS; round += 1) {
    const h = fitHomography(best.map((i) => src[i]), best.map((i) => dst[i]));
    if (!h) return null;
    const ok: number[] = [];
    for (let i = 0; i < src.length; i += 1) if (err(h, i) < threshold) ok.push(i);
    if (round === 2 || ok.length === best.length) return { h, inliers: ok.length };
    best = ok;
  }
  return null;
}

function match(from: Gray[], to: Gray[], pts: Pt[]): { src: Pt[]; dst: Pt[] } {
  const src: Pt[] = [];
  const dst: Pt[] = [];
  for (const p of pts) {
    const q = flowPoint(from, to, p);
    if (!q) continue;
    const back = flowPoint(to, from, q, p);
    if (!back || Math.hypot(back.x - p.x, back.y - p.y) > 0.8) continue;
    src.push(p);
    dst.push(q);
  }
  return { src, dst };
}

export interface TrackStep {
  quad: Quad;
  /** 0 = lost (the last pose is held), 1 = every feature agrees. */
  confidence: number;
}

/**
 * Follows a flat device from one marked frame. Each step moves from the previous frame,
 * then re-aligns against the marked frame so small errors do not add up into drift.
 */
export class PlanarTracker {
  private prev: Gray[];
  private readonly key: Gray[];
  private readonly keyPoints: Pt[];
  private total: Mat3 = IDENTITY;
  private readonly keyQuad: Quad;

  constructor(gray: Gray, quad: Quad) {
    this.key = buildPyramid(gray);
    this.prev = this.key;
    this.keyQuad = quad;
    this.keyPoints = this.corners(gray, quad);
  }

  private corners(gray: Gray, quad: Quad): Pt[] {
    return findCorners(gray, (x, y) => insideQuad(quad, x, y), quadBounds(quad, gray.width, gray.height));
  }

  step(gray: Gray): TrackStep {
    const next = buildPyramid(gray);
    const quad = mapQuad(this.total, this.keyQuad);
    const pts = this.corners(this.prev[0], quad);
    const { src, dst } = match(this.prev, next, pts);
    const found = ransacHomography(src, dst);
    this.prev = next;
    if (!found) return { quad, confidence: 0 };
    const chained = multiply(found.h, this.total);
    if (!isConvexQuad(mapQuad(chained, this.keyQuad))) return { quad, confidence: 0 };
    this.total = this.realign(next, chained) ?? chained;
    return { quad: mapQuad(this.total, this.keyQuad), confidence: found.inliers / Math.max(1, src.length) };
  }

  private realign(next: Gray[], guess: Mat3): Mat3 | null {
    const src: Pt[] = [];
    const dst: Pt[] = [];
    // The window is not warped, so only trust it while the pose is close to the marked one.
    const now = mapQuad(guess, this.keyQuad);
    const edge = (q: Quad) => ({ x: q[1].x - q[0].x, y: q[1].y - q[0].y });
    const a = edge(this.keyQuad);
    const b = edge(now);
    const scale = Math.hypot(b.x, b.y) / Math.max(1, Math.hypot(a.x, a.y));
    const turn = Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y));
    if (scale < 0.85 || scale > 1.18 || turn > 0.17) return null;
    for (const p of this.keyPoints) {
      const g = applyH(guess, p);
      const q = flowPoint(this.key.slice(0, 2), next.slice(0, 2), p, g);
      if (!q || Math.hypot(q.x - g.x, q.y - g.y) > 4) continue;
      src.push(p);
      dst.push(q);
    }
    const fixed = ransacHomography(src, dst, 1);
    if (!fixed || fixed.inliers < Math.max(16, this.keyPoints.length * 0.4)) return null;
    return isConvexQuad(mapQuad(fixed.h, this.keyQuad)) ? fixed.h : null;
  }
}
