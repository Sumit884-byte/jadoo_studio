import { samplePixels, shrink, rectCorners, type Pixels } from "./deviceImage";
import { fitHomography, inflateQuad, insideQuad, lerpQuad, quadBounds, quadSize, type Quad } from "./geometry";
import type { FrameImage, FrontMask } from "./occlusion";

export interface SwapLook {
  /** Multiplies the automatic scene brightness. 1 = as measured. */
  brightness: number;
  /** How much of the real glass's light and shadow stays on the new screen, 0..1. */
  reflections: number;
  /** Corner radius as a fraction of the device's short side. */
  roundness: number;
  /** Extra coverage so no rim of the old device shows. */
  cover: number;
}

export const DEFAULT_LOOK: SwapLook = { brightness: 1, reflections: 0.35, roundness: 0.14, cover: 0.012 };

export interface SceneLook {
  gain: [number, number, number];
  /** Noise sigma in 0..255. */
  grain: number;
  /** Blur sigma in frame pixels. */
  softness: number;
}

/** Room level and tint from the pixels around the device, never from its own screen. */
export function measureScene(frame: FrameImage, quad: Quad, camera: { grain: number; softness: number }): SceneLook {
  const b = quadBounds(inflateQuad(quad, 2), frame.width, frame.height);
  const lum: number[] = [];
  const sum = [0, 0, 0];
  for (let y = b.y0; y < b.y1; y += 5)
    for (let x = b.x0; x < b.x1; x += 5) {
      if (insideQuad(quad, x, y)) continue;
      const i = (y * frame.width + x) * 4;
      const [r, g, bl] = [frame.data[i], frame.data[i + 1], frame.data[i + 2]];
      lum.push(0.3 * r + 0.59 * g + 0.11 * bl);
      sum[0] += r;
      sum[1] += g;
      sum[2] += bl;
    }
  if (lum.length < 20) return { gain: [0.8, 0.8, 0.8], grain: camera.grain * 255, softness: camera.softness };
  lum.sort((p, q) => p - q);
  const level = Math.min(1, Math.max(0.42, 0.25 + (lum[Math.floor(lum.length * 0.92)] / 255) * 0.8));
  const mean = Math.max(1, (sum[0] + sum[1] + sum[2]) / 3);
  // Rooms are often colored by walls and wood, not light: take only a little of the tint.
  const gain = sum.map((s) => level * (1 + Math.min(0.12, Math.max(-0.12, (s / mean - 1) * 0.12)))) as [number, number, number];
  return { gain, grain: camera.grain * 255, softness: camera.softness };
}

/** Distance outside a rounded rectangle, negative inside. */
export function roundedRectDistance(x: number, y: number, w: number, h: number, r: number): number {
  const qx = Math.abs(x - w / 2) - w / 2 + r;
  const qy = Math.abs(y - h / 2) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Texture scaled to the size it is seen at, softened to the footage. */
export function prepareTexture(image: Pixels, quad: Quad, softness: number): Pixels {
  const s = quadSize(quad);
  const k = 1.25 / Math.max(1, softness);
  return shrink(image, Math.max(8, Math.round(s.width * k)), Math.max(8, Math.round(s.height * k)));
}

function maskAt(mask: FrontMask, x: number, y: number): number {
  const u = Math.min(mask.width - 1.001, Math.max(0, x - mask.x0));
  const v = Math.min(mask.height - 1.001, Math.max(0, y - mask.y0));
  const i = (v | 0) * mask.width + (u | 0);
  const fx = u % 1;
  const fy = v % 1;
  return (
    (mask.data[i] * (1 - fx) + mask.data[i + 1] * fx) * (1 - fy) +
    (mask.data[i + mask.width] * (1 - fx) + mask.data[i + mask.width + 1] * fx) * fy
  );
}

/** Coarse light on the old glass, relative to its own middle value. */
function glassLight(frame: FrameImage, quad: Quad, mask: FrontMask | null, maskScale: number) {
  const N = 14;
  const h = fitHomography(rectCorners(1, 1), quad);
  const grid = new Float32Array(N * N);
  const seen: number[] = [];
  if (!h) return () => 0;
  for (let gy = 0; gy < N; gy += 1)
    for (let gx = 0; gx < N; gx += 1) {
      let s = 0;
      let n = 0;
      for (let j = 0; j < 6; j += 1)
        for (let i = 0; i < 6; i += 1) {
          const u = (gx + (i + 0.5) / 6) / N;
          const v = (gy + (j + 0.5) / 6) / N;
          const w = h[6] * u + h[7] * v + h[8];
          const x = Math.round((h[0] * u + h[1] * v + h[2]) / w);
          const y = Math.round((h[3] * u + h[4] * v + h[5]) / w);
          if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
          if (mask && maskAt(mask, x * maskScale, y * maskScale) > 0.15) continue;
          const p = (y * frame.width + x) * 4;
          s += 0.3 * frame.data[p] + 0.59 * frame.data[p + 1] + 0.11 * frame.data[p + 2];
          n += 1;
        }
      grid[gy * N + gx] = n > 5 ? s / n : NaN;
      if (n > 5) seen.push(s / n);
    }
  seen.sort((a, b) => a - b);
  const mid = seen[seen.length >> 1] ?? 0;
  let field = grid.map((v) => (Number.isNaN(v) ? 0 : v - mid));
  for (let pass = 0; pass < 3; pass += 1) {
    field = field.map((_, k) => {
      const x = k % N;
      const y = (k / N) | 0;
      let s = 0;
      let n = 0;
      for (let j = -1; j <= 1; j += 1)
        for (let i = -1; i <= 1; i += 1) {
          if (x + i < 0 || y + j < 0 || x + i >= N || y + j >= N) continue;
          s += field[(y + j) * N + x + i];
          n += 1;
        }
      return s / n;
    });
  }
  return (u: number, v: number) => {
    const x = Math.min(N - 1.001, Math.max(0, u * N - 0.5));
    const y = Math.min(N - 1.001, Math.max(0, v * N - 0.5));
    const i = (y | 0) * N + (x | 0);
    const fx = x % 1;
    const fy = y % 1;
    return (field[i] * (1 - fx) + field[i + 1] * fx) * (1 - fy) + (field[i + N] * (1 - fx) + field[i + N + 1] * fx) * fy;
  };
}

const NOISE = (() => {
  const out = new Float32Array(1 << 16);
  let s = 99;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s + 1) / 4294967297;
  };
  for (let i = 0; i < out.length; i += 1) out[i] = Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
  return out;
})();

export interface CompositeInput {
  /** Edited in place. */
  frame: FrameImage;
  texture: Pixels;
  /** Old device corners in frame pixels, now and one frame earlier (for motion blur). */
  quad: Quad;
  previous: Quad | null;
  mask: FrontMask | null;
  /** Mask pixels per frame pixel. */
  maskScale: number;
  scene: SceneLook;
  look: SwapLook;
  frameIndex: number;
}

export function compositeDevice(input: CompositeInput): void {
  const { frame, texture, mask, maskScale, scene, look } = input;
  const quad = inflateQuad(input.quad, 1 + look.cover);
  const before = input.previous ? inflateQuad(input.previous, 1 + look.cover) : null;
  const travel = before ? Math.max(...quad.map((p, i) => Math.hypot(p.x - before[i].x, p.y - before[i].y))) : 0;
  // A 180° shutter smears half a frame of travel.
  const samples = before && travel > 2.5 ? Math.min(6, 1 + Math.ceil(travel / 4)) : 1;
  const inverse = Array.from({ length: samples }, (_, k) => {
    const q = samples === 1 || !before ? quad : lerpQuad(quad, before, (k / (samples - 1) - 0.5) * 0.5);
    return fitHomography(q, rectCorners(texture.width, texture.height));
  });
  if (inverse.some((h) => !h)) return;
  const light = look.reflections > 0 ? glassLight(frame, input.quad, mask, maskScale) : null;
  const size = quadSize(quad);
  const texel = texture.width / Math.max(1, size.width);
  const radius = look.roundness * Math.min(texture.width, texture.height);
  const edge = Math.max(1, scene.softness * 1.4) * texel;
  const shade = Math.max(3, Math.min(size.width, size.height) * 0.025);
  const box = quadBounds(quad, frame.width, frame.height, 3 + travel);
  const gain = scene.gain.map((g) => g * look.brightness);
  const px = new Float32Array(3);
  const { data, width } = frame;
  for (let y = box.y0; y < box.y1; y += 1)
    for (let x = box.x0; x < box.x1; x += 1) {
      let alpha = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      let u = 0;
      let v = 0;
      for (const h of inverse) {
        const m = h!;
        const w = m[6] * (x + 0.5) + m[7] * (y + 0.5) + m[8];
        const tx = (m[0] * (x + 0.5) + m[1] * (y + 0.5) + m[2]) / w;
        const ty = (m[3] * (x + 0.5) + m[4] * (y + 0.5) + m[5]) / w;
        const a = Math.min(1, Math.max(0, 0.5 - roundedRectDistance(tx, ty, texture.width, texture.height, radius) / edge));
        if (a <= 0) continue;
        samplePixels(texture, tx - 0.5, ty - 0.5, px);
        alpha += a;
        r += px[0] * a;
        g += px[1] * a;
        b += px[2] * a;
        u += tx * a;
        v += ty * a;
      }
      if (alpha <= 0) continue;
      r /= alpha;
      g /= alpha;
      b /= alpha;
      const add = light ? light(u / alpha / texture.width, v / alpha / texture.height) * look.reflections : 0;
      alpha /= samples;
      let shadow = 1;
      if (mask) {
        const mx = (x + 0.5) * maskScale - 0.5;
        const my = (y + 0.5) * maskScale - 0.5;
        alpha *= 1 - maskAt(mask, mx, my);
        if (alpha <= 0) continue;
        // Fingers darken the glass right next to them; without it they look pasted on.
        const s = shade * maskScale;
        const close = (maskAt(mask, mx - s, my - s) + maskAt(mask, mx + s, my - s) + maskAt(mask, mx, my - s * 1.6) + maskAt(mask, mx - s * 1.4, my)) / 4;
        shadow = 1 - 0.22 * close;
      }
      const noise = NOISE[(x * 7919 + y * 104729 + input.frameIndex * 15485863) & 65535] * scene.grain;
      const i = (y * width + x) * 4;
      data[i] = data[i] * (1 - alpha) + (r * gain[0] * shadow + add + noise) * alpha;
      data[i + 1] = data[i + 1] * (1 - alpha) + (g * gain[1] * shadow + add + noise) * alpha;
      data[i + 2] = data[i + 2] * (1 - alpha) + (b * gain[2] * shadow + add + noise) * alpha;
    }
}
