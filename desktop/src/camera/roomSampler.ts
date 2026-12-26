import { analyzeCameraLook, blendCameraLook } from "./cameraMatch";
import type { CameraLook } from "./cameraMatch";
import { analyzeRoomLight, blendRoomLight } from "./roomLight";
import type { RoomLight } from "./roomLight";
import { drawMirroredCoverImage } from "./videoCover";

export interface RoomSample {
  light: RoomLight;
  look: CameraLook;
  /** Small display-oriented frame, reused between samples. */
  frame: HTMLCanvasElement;
}

const INTERVAL_MS = 250;
const EASE = 0.3;
const FRAME_W = 64;
const FRAME_H = 36;
const PATCH = 64;
const PATCH_COLS = 3;
const PATCH_ROWS = 2;
/** A jump this long on the take is a seek, not the light changing. */
const SEEK_S = 0.75;

/** Reads light and camera character from the playing video. Pixels never leave this object. */
export class RoomSampler {
  private readonly frame = document.createElement("canvas");
  private readonly patch = document.createElement("canvas");
  private last: RoomSample | null = null;
  private source: HTMLVideoElement | null = null;
  private sampledAt = -Infinity;
  private mediaTime = 0;

  constructor() {
    this.frame.width = FRAME_W;
    this.frame.height = FRAME_H;
    this.patch.width = PATCH;
    this.patch.height = PATCH;
  }

  /** `focus` is the hand position in raw video coordinates (0..1), where sharpness matters. */
  sample(
    video: HTMLVideoElement,
    displayW: number,
    displayH: number,
    focus: { x: number; y: number },
  ): RoomSample | null {
    const sameSource = this.source === video;
    if (video.readyState < 2 || video.seeking || !video.videoWidth || displayW < 2 || displayH < 2) {
      return sameSource ? this.last : null;
    }
    const jumped = !sameSource || Math.abs(video.currentTime - this.mediaTime) > SEEK_S;
    const now = performance.now();
    if (!jumped && now - this.sampledAt < INTERVAL_MS) return this.last;

    const pixels = this.readFrame(video, displayW, displayH);
    const look = pixels && this.readLook(video, focus, pixels);
    if (!pixels || !look) return null;
    const light = analyzeRoomLight(pixels, FRAME_W, FRAME_H);
    const ease = jumped || !this.last ? 1 : EASE;
    this.last = {
      light: this.last ? blendRoomLight(this.last.light, light, ease) : light,
      look: this.last ? blendCameraLook(this.last.look, look, ease) : look,
      frame: this.frame,
    };
    this.source = video;
    this.sampledAt = now;
    this.mediaTime = video.currentTime;
    return this.last;
  }

  private readFrame(
    video: HTMLVideoElement,
    displayW: number,
    displayH: number,
  ): Uint8ClampedArray | null {
    const ctx = this.frame.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.save();
    // The cover crop is computed for the preview box, then squeezed into the sample canvas.
    ctx.scale(FRAME_W / displayW, FRAME_H / displayH);
    ctx.imageSmoothingQuality = "medium";
    drawMirroredCoverImage(ctx, video, video.videoWidth, video.videoHeight, displayW, displayH, 1);
    ctx.restore();
    return ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
  }

  private readLook(
    video: HTMLVideoElement,
    focus: { x: number; y: number },
    frame: Uint8ClampedArray,
  ): CameraLook | null {
    const ctx = this.patch.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const patches: Uint8ClampedArray[] = [];
    for (let row = 0; row < PATCH_ROWS; row += 1) {
      for (let col = 0; col < PATCH_COLS; col += 1) {
        const cx = focus.x * vw + (col - (PATCH_COLS - 1) / 2) * vw * 0.12;
        const cy = focus.y * vh + (row - (PATCH_ROWS - 1) / 2) * vh * 0.22;
        const sx = Math.round(Math.min(Math.max(0, vw - PATCH), Math.max(0, cx - PATCH / 2)));
        const sy = Math.round(Math.min(Math.max(0, vh - PATCH), Math.max(0, cy - PATCH / 2)));
        ctx.drawImage(video, sx, sy, PATCH, PATCH, 0, 0, PATCH, PATCH);
        patches.push(ctx.getImageData(0, 0, PATCH, PATCH).data);
      }
    }
    return analyzeCameraLook(patches, PATCH, frame);
  }
}
