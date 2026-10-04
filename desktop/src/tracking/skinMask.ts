export interface SkinMask {
  data: Float32Array;
  width: number;
  height: number;
}

/** selfie_multiclass: 0 background, 1 hair, 2 body-skin, 3 face-skin, 4 clothes, 5 others. */
export function skinIndexFromLabels(labels: string[]): number {
  const i = labels.findIndex((label) => /body.?skin|body_skin/i.test(label));
  if (i >= 0) return i;
  const skin = labels.findIndex((label) => /skin/i.test(label) && !/face/i.test(label));
  return skin >= 0 ? skin : 2;
}

/** PNG mattes from the local RMBG service are grayscale RGB, alpha=255. */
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
  for (let y = 0; y < dh; y += 1) {
    const sy = Math.min(height - 1, Math.floor((y * height) / dh));
    for (let x = 0; x < dw; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x * width) / dw));
      const conf = data[sy * width + sx] ?? 0;
      const i = (y * dw + x) * 4;
      pixels[i] = 255;
      pixels[i + 1] = 255;
      pixels[i + 2] = 255;
      pixels[i + 3] = conf >= threshold ? 255 : 0;
    }
  }
}
