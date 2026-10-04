import { imageDataToSkinMask, type SkinMask } from "./skinMask";
import { resolveVisionBase } from "./visionEndpoint";

const MIN_INTERVAL_MS = 140;
const MAX_EDGE = 384;

export class ServiceMatteSegmenter {
  private last: SkinMask | null = null;
  private lastAt = 0;
  private busy = false;
  private failed = false;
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
  }

  request(video: HTMLVideoElement, now: number): SkinMask | null {
    if (this.failed || video.readyState < 2) return this.last;
    if (this.busy || now - this.lastAt < MIN_INTERVAL_MS) return this.last;
    this.busy = true;
    this.lastAt = now;
    void this.send(video)
      .catch(() => {
        this.failed = true;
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

  private async send(video: HTMLVideoElement): Promise<void> {
    const scale = MAX_EDGE / Math.max(video.videoWidth, video.videoHeight, 1);
    const w = Math.max(2, Math.round(video.videoWidth * Math.min(1, scale)));
    const h = Math.max(2, Math.round(video.videoHeight * Math.min(1, scale)));
    this.grab.width = w;
    this.grab.height = h;
    const ctx = this.grab.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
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
    const png = await createImageBitmap(await res.blob());
    this.read.width = png.width;
    this.read.height = png.height;
    const readCtx = this.read.getContext("2d");
    if (!readCtx) return;
    readCtx.drawImage(png, 0, 0);
    this.last = imageDataToSkinMask(readCtx.getImageData(0, 0, png.width, png.height));
    png.close();
  }
}
