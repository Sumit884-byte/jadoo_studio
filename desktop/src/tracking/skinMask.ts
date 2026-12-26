import type { FrameBox } from "./handBox";

export interface SkinMask {
  data: Float32Array;
  width: number;
  height: number;
  /** The part of the frame this mask covers. Missing means all of it. */
  box?: FrameBox;
}

/** selfie_multiclass: 0 background, 1 hair, 2 body-skin, 3 face-skin, 4 clothes, 5 others. */
export function skinIndexFromLabels(labels: string[]): number {
  const i = labels.findIndex((label) => /body.?skin|body_skin/i.test(label));
  if (i >= 0) return i;
  const skin = labels.findIndex((label) => /skin/i.test(label) && !/face/i.test(label));
  return skin >= 0 ? skin : 2;
}

/** PNG mattes from the local vision service are grayscale RGB, alpha=255. */
export function imageDataToSkinMask(image: ImageData): SkinMask {
  const data = new Float32Array(image.width * image.height);
  for (let i = 0, p = 0; i < image.data.length; i += 4, p += 1) {
    data[p] = image.data[i] / 255;
  }
  return { data, width: image.width, height: image.height };
}

/** Hard alpha from a confidence map. Real silhouette, no sausage. */
export function paintConfidenceAlpha(
  dest: ImageData,
  mask: SkinMask,
  threshold = 0.42,
): void {
  const { data, width, height } = mask;
  const dw = dest.width;
  const dh = dest.height;
  const pixels = dest.data;
  const box = mask.box ?? { x: 0, y: 0, width: 1, height: 1 };
  for (let y = 0; y < dh; y += 1) {
    const v = ((y + 0.5) / dh - box.y) / box.height;
    const sy = Math.min(height - 1, Math.floor(v * height));
    for (let x = 0; x < dw; x += 1) {
      const u = ((x + 0.5) / dw - box.x) / box.width;
      const sx = Math.min(width - 1, Math.floor(u * width));
      const conf = u < 0 || u > 1 || v < 0 || v > 1 ? 0 : (data[sy * width + sx] ?? 0);
      const i = (y * dw + x) * 4;
      pixels[i] = 255;
      pixels[i + 1] = 255;
      pixels[i + 2] = 255;
      pixels[i + 3] = conf >= threshold ? 255 : 0;
    }
  }
}
