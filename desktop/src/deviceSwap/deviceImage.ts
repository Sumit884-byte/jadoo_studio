import { applyH, fitHomography, quadSize, type Pt, type Quad } from "./geometry";

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function rectCorners(width: number, height: number): Quad {
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
}

export function samplePixels(src: Pixels, x: number, y: number, out: Float32Array): void {
  const cx = Math.min(src.width - 1.001, Math.max(0, x));
  const cy = Math.min(src.height - 1.001, Math.max(0, y));
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const i = (y0 * src.width + x0) * 4;
  const j = i + src.width * 4;
  for (let c = 0; c < 3; c += 1) {
    out[c] =
      (src.data[i + c] * (1 - fx) + src.data[i + 4 + c] * fx) * (1 - fy) +
      (src.data[j + c] * (1 - fx) + src.data[j + 4 + c] * fx) * fy;
  }
}

/** Flatten the marked device out of a photo, as if scanned. */
export function rectify(photo: Pixels, quad: Quad, width: number, height: number): Pixels {
  const h = fitHomography(rectCorners(width, height), quad as Pt[]);
  const data = new Uint8ClampedArray(width * height * 4);
  if (!h) return { data, width, height };
  const px = new Float32Array(3);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const p = applyH(h, { x: x + 0.5, y: y + 0.5 });
      samplePixels(photo, p.x - 0.5, p.y - 0.5, px);
      const i = (y * width + x) * 4;
      data[i] = px[0];
      data[i + 1] = px[1];
      data[i + 2] = px[2];
      data[i + 3] = 255;
    }
  return { data, width, height };
}

/**
 * Several photos of the same front, taken from slightly different spots, move the glare
 * around. Glare only ever adds light, so a low middle value per pixel removes it.
 */
export function mergePhotos(images: Pixels[]): Pixels {
  if (images.length === 1) return images[0];
  const { width, height } = images[0];
  const data = new Uint8ClampedArray(width * height * 4);
  const mean = images.map((img) => {
    let s = 0;
    for (let i = 0; i < img.data.length; i += 4) s += img.data[i] + img.data[i + 1] + img.data[i + 2];
    return Math.max(1, s);
  });
  const gain = mean.map((m) => mean[0] / m);
  const pick = (images.length - 1) >> 1;
  const order = images.map((_, k) => k);
  const luma = new Float32Array(images.length);
  for (let i = 0; i < data.length; i += 4) {
    images.forEach((img, k) => {
      luma[k] = (img.data[i] * 0.3 + img.data[i + 1] * 0.59 + img.data[i + 2] * 0.11) * gain[k];
    });
    order.sort((a, b) => luma[a] - luma[b]);
    const k = order[pick];
    for (let c = 0; c < 3; c += 1) data[i + c] = images[k].data[i + c] * gain[k];
    data[i + 3] = 255;
  }
  return { data, width, height };
}

/** Texture size for a photo quad: keep its proportions, cap the long side. */
export function textureSize(quad: Quad, maxSide = 1400): { width: number; height: number } {
  const s = quadSize(quad);
  const k = maxSide / Math.max(s.width, s.height, 1);
  return { width: Math.max(16, Math.round(s.width * k)), height: Math.max(16, Math.round(s.height * k)) };
}

/** Area-average shrink. Bilinear alone shimmers when a big photo lands on a small phone. */
export function shrink(src: Pixels, width: number, height: number): Pixels {
  if (width >= src.width || height >= src.height) return src;
  const sum = new Float32Array(width * height * 3);
  const count = new Float32Array(width * height);
  for (let y = 0; y < src.height; y += 1) {
    const ty = Math.min(height - 1, Math.floor((y * height) / src.height));
    for (let x = 0; x < src.width; x += 1) {
      const t = ty * width + Math.min(width - 1, Math.floor((x * width) / src.width));
      const i = (y * src.width + x) * 4;
      sum[t * 3] += src.data[i];
      sum[t * 3 + 1] += src.data[i + 1];
      sum[t * 3 + 2] += src.data[i + 2];
      count[t] += 1;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let t = 0; t < count.length; t += 1) {
    for (let c = 0; c < 3; c += 1) data[t * 4 + c] = sum[t * 3 + c] / count[t];
    data[t * 4 + 3] = 255;
  }
  return { data, width, height };
}

/** Unbranded stand-in for when there is no photo yet. */
export function drawGenericPhone(): Pixels {
  const w = 640;
  const h = 1372;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.fillStyle = "#8b8f97";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#08090c";
  ctx.beginPath();
  ctx.roundRect(9, 9, w - 18, h - 18, 80);
  ctx.fill();
  const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
  g.addColorStop(0, "#27406b");
  g.addColorStop(0.55, "#6f6a9c");
  g.addColorStop(1, "#d99a86");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(24, 24, w - 48, h - 48, 66);
  ctx.fill();
  ctx.fillStyle = "#06070a";
  ctx.beginPath();
  ctx.arc(w / 2, 70, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f5f6f8";
  ctx.textAlign = "center";
  ctx.font = "500 150px system-ui, sans-serif";
  ctx.fillText("10:24", w / 2, h * 0.24);
  ctx.font = "500 34px system-ui, sans-serif";
  ctx.fillText("Saturday", w / 2, h * 0.28);
  ctx.beginPath();
  ctx.roundRect(w * 0.34, h - 52, w * 0.32, 8, 4);
  ctx.fill();
  return ctx.getImageData(0, 0, w, h);
}
