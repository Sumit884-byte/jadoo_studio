/** Offline smoothing: every value is weighed against frames before and after it, so nothing lags. */

/** Reads past either end by continuing the motion there instead of flattening it. */
function at(values: number[], i: number): number {
  const last = values.length - 1;
  if (i < 0) return 2 * values[0] - values[Math.min(last, -i)];
  if (i > last) return 2 * values[last] - values[Math.max(0, 2 * last - i)];
  return values[i];
}

export function median5(values: number[]): number[] {
  return values.map((_, i) => {
    const near = [-2, -1, 0, 1, 2].map((d) => at(values, i + d)).sort((a, b) => a - b);
    return near[2];
  });
}

/** `ends`: "extend" carries motion on past the ends, "mirror" suits noisy evidence with no direction. */
export function gaussian(values: number[], sigma: number, ends: "extend" | "mirror" = "extend"): number[] {
  if (values.length < 2 || sigma <= 0) return [...values];
  const r = Math.ceil(sigma * 3);
  const weights = Array.from({ length: r * 2 + 1 }, (_, k) => Math.exp(-0.5 * ((k - r) / sigma) ** 2));
  const total = weights.reduce((a, b) => a + b, 0);
  const last = values.length - 1;
  const mirror = (i: number) => values[Math.min(last, Math.max(0, i < 0 ? -i - 1 : i > last ? 2 * last - i + 1 : i))];
  const read = ends === "mirror" ? mirror : (i: number) => at(values, i);
  return values.map((_, i) => weights.reduce((sum, w, k) => sum + w * read(i + k - r), 0) / total);
}
