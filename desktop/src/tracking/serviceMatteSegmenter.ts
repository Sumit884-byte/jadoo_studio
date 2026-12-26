import { imageDataToSkinMask, type SkinMask } from "./skinMask";
import type { FrameBox } from "./handBox";
import { resolveVisionBase } from "./visionEndpoint";

const MIN_INTERVAL_MS = 140;
const MAX_EDGE = 640;
const RETRY_MS = 5000;

export class ServiceMatteSegmenter {
  private last: SkinMask | null = null;
  private lastAt = 0;
  private busy = false;
  private failed = false;
  private retryAt = 0;
  private readonly grab = document.createElement("canvas");
  private readonly read = document.createElement("canvas");
  private readonly base: string;

  constructor(endpoint: string) {
    this.base = resolveVisionBase(endpoint);
  }

  async init(): Promise<void> {
    try {
      const res = await fetch(`${this.base}/health`);
      const json = (await res.json()) as { ok?: boolean };
      this.failed = !res.ok || json.ok === false;
    } catch {
      this.failed = true;
    }
    if (this.failed) this.markDown();
  }

  request(video: HTMLVideoElement, now: number, box?: FrameBox): SkinMask | null {
    if (this.failed) {
      // The service may be started after the studio; keep probing so the fallback is not permanent.
      if (!this.busy && performance.now() >= this.retryAt) {
        this.busy = true;
        void this.init().finally(() => {
          this.busy = false;
        });
      }
      return null;
    }
    if (video.readyState < 2) return this.last;
    if (this.busy || now - this.lastAt < MIN_INTERVAL_MS) return this.last;
    this.busy = true;
    this.lastAt = now;
    void this.send(video, box)
      .catch(() => {
        this.markDown();
      })
      .finally(() => {
        this.busy = false;
      });
    return this.last;
  }

  ready(): boolean {
    return this.last !== null;
  }

  async dispose(): Promise<void> {
    this.last = null;
  }

  /** A stale matte would block the MediaPipe fallback, so drop it. */
  private markDown(): void {
    this.failed = true;
    this.last = null;
    this.retryAt = performance.now() + RETRY_MS;
  }

  private async send(video: HTMLVideoElement, box: FrameBox = { x: 0, y: 0, width: 1, height: 1 }): Promise<void> {
    const sw = box.width * video.videoWidth;
    const sh = box.height * video.videoHeight;
    const scale = Math.min(1, MAX_EDGE / Math.max(sw, sh, 1));
    const w = Math.max(2, Math.round(sw * scale));
    const h = Math.max(2, Math.round(sh * scale));
    this.grab.width = w;
    this.grab.height = h;
    const ctx = this.grab.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, box.x * video.videoWidth, box.y * video.videoHeight, sw, sh, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => {
      this.grab.toBlob((next) => resolve(next), "image/jpeg", 0.72);
    });
    if (!blob) return;
    const res = await fetch(`${this.base}/v1/matte`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: blob,
    });
    if (!res.ok) throw new Error(`vision ${res.status}`);
    if (res.status === 204) {
      // Nobody found: let the MediaPipe fallback look instead of keeping an old matte.
      this.last = null;
      return;
    }
    const png = await createImageBitmap(await res.blob());
    this.read.width = png.width;
    this.read.height = png.height;
    const readCtx = this.read.getContext("2d");
    if (!readCtx) return;
    readCtx.drawImage(png, 0, 0);
    this.last = { ...imageDataToSkinMask(readCtx.getImageData(0, 0, png.width, png.height)), box };
    png.close();
  }
}
