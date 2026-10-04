import type { HandLandmark } from "../tracking/types";

export interface VideoCoverTransform {
  scale: number;
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
}

export function getVideoCoverTransform(
  videoWidth: number,
  videoHeight: number,
  displayWidth: number,
  displayHeight: number,
): VideoCoverTransform {
  const scale = Math.max(displayWidth / videoWidth, displayHeight / videoHeight);
  const srcW = displayWidth / scale;
  const srcH = displayHeight / scale;
  const srcX = (videoWidth - srcW) / 2;
  const srcY = (videoHeight - srcH) / 2;
  return { scale, srcX, srcY, srcW, srcH };
}

/** Map MediaPipe landmark to preview pixels (matches object-fit: cover + optional mirror). */
export function landmarkToPreviewPixels(
  lm: HandLandmark,
  videoWidth: number,
  videoHeight: number,
  displayWidth: number,
  displayHeight: number,
  mirror: boolean,
): { x: number; y: number } {
  const { scale, srcX, srcY } = getVideoCoverTransform(
    videoWidth,
    videoHeight,
    displayWidth,
    displayHeight,
  );
  let x = (lm.x * videoWidth - srcX) * scale;
  const y = (lm.y * videoHeight - srcY) * scale;
  if (mirror) x = displayWidth - x;
  return { x, y };
}

export function drawVideoCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  displayWidth: number,
  displayHeight: number,
): void {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  drawCoverImage(ctx, video, vw, vh, displayWidth, displayHeight);
}

/** Same object-fit: cover crop as the camera preview, from any image source. */
export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  displayWidth: number,
  displayHeight: number,
): void {
  if (!sourceWidth || !sourceHeight) return;
  const { srcX, srcY, srcW, srcH } = getVideoCoverTransform(
    sourceWidth,
    sourceHeight,
    displayWidth,
    displayHeight,
  );
  ctx.drawImage(source, srcX, srcY, srcW, srcH, 0, 0, displayWidth, displayHeight);
}

export function drawMirroredCoverImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  displayWidth: number,
  displayHeight: number,
  dpr: number,
): void {
  ctx.save();
  ctx.translate(displayWidth * dpr, 0);
  ctx.scale(-dpr, dpr);
  drawCoverImage(ctx, source, sourceWidth, sourceHeight, displayWidth, displayHeight);
  ctx.restore();
}
