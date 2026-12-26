/** How the camera renders a scene, so the phone can be given the same grain, softness and blacks. */
export interface CameraLook {
  /** Noise standard deviation in 0..1 sRGB luma, per video pixel. */
  grain: number;
  /** Gaussian sigma of the sharpest edges, in video pixels. */
  softness: number;
  /** Darkest luma the camera produces, 0..1 sRGB. */
  black: number;
}

export const NEUTRAL_LOOK: CameraLook = { grain: 0, softness: 0, black: 0 };

const BLOCK = 16;
const MAX_GRAIN = 0.06;
const MAX_SOFTNESS = 2.5;
/** Typical webcam black. A frame with nothing dark in it must not lift the phone any further. */
const MAX_BLACK = 0.04;
/** An edge must span this much luma before its width means anything. */
const MIN_EDGE_CONTRAST = 0.18;
const EDGE_REACH = 6;
/** What the renderer's own antialiasing already softens, in device pixels. */
const RENDER_SOFTNESS = 0.4;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export function toLuma(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length / 4);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  }
  return out;
}

/** Immerkær noise estimate on one block; it cancels flat areas and linear gradients. */
function blockNoise(luma: Float32Array, width: number, x0: number, y0: number): number {
  let sum = 0;
  for (let y = y0 + 1; y < y0 + BLOCK - 1; y += 1) {
    for (let x = x0 + 1; x < x0 + BLOCK - 1; x += 1) {
      const i = y * width + x;
      sum += Math.abs(
        luma[i - width - 1] - 2 * luma[i - width] + luma[i - width + 1] -
          2 * luma[i - 1] + 4 * luma[i] - 2 * luma[i + 1] +
          luma[i + width - 1] - 2 * luma[i + width] + luma[i + width + 1],
      );
    }
  }
  return (Math.sqrt(Math.PI / 2) * sum) / (6 * (BLOCK - 2) ** 2);
}

/** Noise of the flatter blocks. Clipped blocks read as noise-free, so they are skipped. */
export function estimateGrain(luma: Float32Array, width: number, height: number): number {
  const sigmas: number[] = [];
  for (let y = 0; y + BLOCK <= height; y += BLOCK) {
    for (let x = 0; x + BLOCK <= width; x += BLOCK) {
      let mean = 0;
      for (let j = 0; j < BLOCK; j += 1) {
        for (let i = 0; i < BLOCK; i += 1) mean += luma[(y + j) * width + x + i];
      }
      mean /= BLOCK * BLOCK;
      if (mean > 0.04 && mean < 0.95) sigmas.push(blockNoise(luma, width, x, y));
    }
  }
  return Math.min(MAX_GRAIN, percentile(sigmas, 0.3));
}

/** Width of horizontal luma steps. A step blurred by sigma has peak slope contrast / (sigma·√2π). */
export function edgeSigmas(luma: Float32Array, width: number, height: number): number[] {
  const sigmas: number[] = [];
  for (let y = 0; y < height; y += 2) {
    let peak = 0;
    let at = -1;
    for (let x = EDGE_REACH; x < width - EDGE_REACH; x += 1) {
      const slope = Math.abs(luma[y * width + x + 1] - luma[y * width + x]);
      if (slope > peak) {
        peak = slope;
        at = x;
      }
    }
    if (at < 0) continue;
    const row = y * width + at;
    const contrast = Math.abs(luma[row + EDGE_REACH] - luma[row - EDGE_REACH + 1]);
    if (contrast >= MIN_EDGE_CONTRAST) sigmas.push(contrast / (peak * Math.sqrt(2 * Math.PI)));
  }
  return sigmas;
}

/**
 * Read the camera look from square RGBA patches cut at native video resolution. `frame` is the
 * whole picture, small: the patches alone may hold nothing dark to read the black level from.
 */
export function analyzeCameraLook(
  patches: Uint8ClampedArray[],
  size: number,
  frame: Uint8ClampedArray,
): CameraLook {
  const lumas = patches.map(toLuma);
  const grains = lumas.map((l) => estimateGrain(l, size, size)).filter((g) => g > 0);
  const edges = lumas.flatMap((l) => edgeSigmas(l, size, size));
  const darks = [...lumas, toLuma(frame)].map((l) => percentile(Array.from(l), 0.02));
  return {
    grain: percentile(grains, 0.5),
    softness: Math.min(MAX_SOFTNESS, percentile(edges, 0.2)),
    black: Math.min(MAX_BLACK, Math.min(1, ...darks)),
  };
}

export function blendCameraLook(from: CameraLook, to: CameraLook, t: number): CameraLook {
  return {
    grain: from.grain + (to.grain - from.grain) * t,
    softness: from.softness + (to.softness - from.softness) * t,
    black: from.black + (to.black - from.black) * t,
  };
}

/** Convert video-pixel measurements to device pixels. `scale` = device pixels per video pixel. */
export function lookOnScreen(
  look: CameraLook,
  scale: number,
): { grain: number; grainSize: number; blur: number } {
  return {
    // Shrinking the video averages its noise away; enlarging it makes the grain coarser.
    grain: look.grain * Math.min(1, scale),
    grainSize: Math.max(1, scale),
    blur: Math.sqrt(Math.max(0, (look.softness * scale) ** 2 - RENDER_SOFTNESS ** 2)),
  };
}
