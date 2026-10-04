export interface Pt {
  x: number;
  y: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): {
  dist: number;
  t: number;
} {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 <= 1e-6 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  return { dist: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

export function radiusAtPoint(x: number, y: number, points: Pt[], radii: number[]): number {
  let best = Infinity;
  let radius = radii[0] ?? 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const { dist, t } = distToSegment(x, y, a.x, a.y, b.x, b.y);
    if (dist < best) {
      best = dist;
      radius = radii[i] * (1 - t) + radii[i + 1] * t;
    }
  }
  return radius;
}

export function distToPolyline(x: number, y: number, points: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const { dist } = distToSegment(x, y, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y);
    if (dist < best) best = dist;
  }
  return best;
}

function chroma(c: Rgb): { cb: number; cr: number } {
  return {
    cb: 128 - 0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b,
    cr: 128 + 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b,
  };
}

/** Keep pixels that match sampled finger color; drop wall / shirt / bg. */
export function isFingerColor(pixel: Rgb, samples: Rgb[]): boolean {
  if (samples.length === 0) return false;
  const pc = chroma(pixel);
  for (const s of samples) {
    const rgb = (pixel.r - s.r) ** 2 + (pixel.g - s.g) ** 2 + (pixel.b - s.b) ** 2;
    const sc = chroma(s);
    const ch = (pc.cb - sc.cb) ** 2 + (pc.cr - sc.cr) ** 2;
    if (rgb < 52 * 52 || ch < 16 * 16) return true;
  }
  return false;
}

export function sampleRgb(data: ImageData, x: number, y: number): Rgb | null {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= data.width || iy >= data.height) return null;
  const i = (iy * data.width + ix) * 4;
  return { r: data.data[i], g: data.data[i + 1], b: data.data[i + 2] };
}

function sampleFingerColors(frame: ImageData, points: Pt[]): Rgb[] {
  const samples: Rgb[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const c = sampleRgb(frame, points[i].x, points[i].y);
    if (c) samples.push(c);
    if (i >= points.length - 1) continue;
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    const mid = sampleRgb(frame, mx, my);
    if (mid) samples.push(mid);
  }
  return samples;
}

/**
 * Keep the camera finger silhouette. The polyline radius is only a loose
 * search envelope — color decides the outline, not a sausage.
 */
export function cropMaskToFinger(
  mask: ImageData,
  frame: ImageData,
  points: Pt[],
  radii: number[],
): void {
  const samples = sampleFingerColors(frame, points);
  const pixels = mask.data;
  const src = frame.data;
  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    if (pixels[i + 3] < 8) {
      pixels[i + 3] = 0;
      continue;
    }
    const x = p % mask.width;
    const y = (p / mask.width) | 0;
    const dist = distToPolyline(x, y, points);
    const radius = radiusAtPoint(x, y, points, radii);
    if (dist > radius * 1.55) {
      pixels[i + 3] = 0;
      continue;
    }
    const pixel = { r: src[i], g: src[i + 1], b: src[i + 2] };
    pixels[i + 3] = isFingerColor(pixel, samples) ? 255 : 0;
  }
}
