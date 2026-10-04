import { drawVideoCover } from "./videoCover";

/** Capture a mirrored still that matches the selfie camera preview. */
export function captureMirroredStill(
  video: HTMLVideoElement,
  displayWidth: number,
  displayHeight: number,
): string | null {
  const width = Math.max(1, Math.round(displayWidth));
  const height = Math.max(1, Math.round(displayHeight));
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  drawVideoCover(ctx, video, width, height);
  return canvas.toDataURL("image/jpeg", 0.84);
}
