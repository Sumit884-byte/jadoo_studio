/** 1€ filter: low jitter at rest, fast response when the hand moves. */
export class OneEuroFilter {
  private prev: number | null = null;
  private dxPrev = 0;
  private tPrev = 0;

  constructor(
    private minCutoff: number,
    private beta: number,
    private dCutoff = 1,
  ) {}

  reset(): void {
    this.prev = null;
    this.dxPrev = 0;
    this.tPrev = 0;
  }

  filter(value: number, timestampMs: number): number {
    if (this.prev == null) {
      this.prev = value;
      this.tPrev = timestampMs;
      this.dxPrev = 0;
      return value;
    }

    const dt = Math.max(0.001, (timestampMs - this.tPrev) / 1000);
    this.tPrev = timestampMs;
    const dx = (value - this.prev) / dt;
    this.dxPrev = lowpass(dx, this.dxPrev, alpha(dt, this.dCutoff));
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dxPrev);
    this.prev = lowpass(value, this.prev, alpha(dt, cutoff));
    return this.prev;
  }
}

function alpha(dt: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

function lowpass(value: number, prev: number, a: number): number {
  return a * value + (1 - a) * prev;
}

export function unwrapAngle(next: number, prev: number): number {
  let delta = next - prev;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  return prev + delta;
}
