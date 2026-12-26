/** What the camera frame says about the light in the room. Display space: +x right, +y up. */
export interface RoomLight {
  /** Light level relative to a normally lit room (1). */
  gain: number;
  /** Light colour as RGB multipliers with a luma of about 1. */
  tint: [number, number, number];
  /** Side the light comes from, −1..1 on each axis. 0,0 = even light. */
  dirX: number;
  dirY: number;
}

/** Mean linear luma of a normally lit, auto-exposed webcam frame (saved takes read about 0.36). */
const REFERENCE_LUMA = 0.3;
/** Part of the measured colour cast to keep; the rest is probably wall paint and skin. */
const TINT_STRENGTH = 0.6;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Read the room from a small RGBA frame that is already in display orientation. */
export function analyzeRoomLight(data: Uint8ClampedArray, width: number, height: number): RoomLight {
  let sum = 0;
  let sumX = 0;
  let sumY = 0;
  const cast = [0, 0, 0];
  let castWeight = 0;

  for (let y = 0; y < height; y += 1) {
    const ny = 1 - (2 * (y + 0.5)) / height;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const max = Math.max(data[i], data[i + 1], data[i + 2]);
      const min = Math.min(data[i], data[i + 1], data[i + 2]);
      const r = LINEAR[data[i]];
      const g = LINEAR[data[i + 1]];
      const b = LINEAR[data[i + 2]];
      const l = luma(r, g, b);
      sum += l;
      sumX += l * ((2 * (x + 0.5)) / width - 1);
      sumY += l * ny;
      // Near-grey, unclipped surfaces show the light's colour; saturated ones show their own.
      if (max < 250 && max > 24) {
        const weight = (min / max) ** 2;
        cast[0] += r * weight;
        cast[1] += g * weight;
        cast[2] += b * weight;
        castWeight += l * weight;
      }
    }
  }

  const count = Math.max(1, width * height);
  const channel = (v: number) =>
    castWeight > 1e-6 ? clamp(1 + (v / castWeight - 1) * TINT_STRENGTH, 0.7, 1.35) : 1;
  return {
    gain: clamp((sum / count / REFERENCE_LUMA) ** 0.7, 0.3, 1.7),
    tint: [channel(cast[0]), channel(cast[1]), channel(cast[2])],
    dirX: sum > 1e-6 ? clamp((sumX / sum) * 2.5, -1, 1) : 0,
    dirY: sum > 1e-6 ? clamp((sumY / sum) * 2.5, -1, 1) : 0,
  };
}

export function blendRoomLight(from: RoomLight, to: RoomLight, t: number): RoomLight {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    gain: mix(from.gain, to.gain),
    tint: [
      mix(from.tint[0], to.tint[0]),
      mix(from.tint[1], to.tint[1]),
      mix(from.tint[2], to.tint[2]),
    ],
    dirX: mix(from.dirX, to.dirX),
    dirY: mix(from.dirY, to.dirY),
  };
}
