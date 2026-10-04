export function pixelDiffSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

/** Soft alpha: 0 = plate (background), 1 = live subject. */
export function subjectAlpha(diffSq: number, low: number, high: number): number {
  if (diffSq <= low) return 0;
  if (diffSq >= high) return 1;
  return (diffSq - low) / (high - low);
}

export function subtractPlate(
  live: ImageData,
  plate: ImageData,
  out: ImageData,
  low = 28 * 28,
  high = 58 * 58,
): void {
  const a = live.data;
  const b = plate.data;
  const o = out.data;
  const n = Math.min(a.length, b.length, o.length);
  for (let i = 0; i < n; i += 4) {
    o[i] = a[i];
    o[i + 1] = a[i + 1];
    o[i + 2] = a[i + 2];
    o[i + 3] = Math.round(255 * subjectAlpha(pixelDiffSq(a[i], a[i + 1], a[i + 2], b[i], b[i + 1], b[i + 2]), low, high));
  }
}

export function mixMask(prev: ImageData | null, next: ImageData, out: ImageData, keep = 0.62): void {
  const n = next.data;
  const o = out.data;
  if (!prev || prev.data.length !== n.length) {
    o.set(n);
    return;
  }
  const p = prev.data;
  for (let i = 3; i < n.length; i += 4) {
    o[i - 3] = n[i - 3];
    o[i - 2] = n[i - 2];
    o[i - 1] = n[i - 1];
    o[i] = Math.round(p[i] * keep + n[i] * (1 - keep));
  }
}
