import { MediaPipeSkinSegmenter } from "./mediapipeSkinSegmenter";
import { ServiceMatteSegmenter } from "./serviceMatteSegmenter";
import type { SkinMask } from "./skinMask";

/** Prefer the local/Render RMBG service; keep MediaPipe as a no-network fallback. */
export class HybridSkinSegmenter {
  private readonly service: ServiceMatteSegmenter;
  private readonly mediapipe = new MediaPipeSkinSegmenter();

  constructor(endpoint: string) {
    this.service = new ServiceMatteSegmenter(endpoint);
  }

  async init(): Promise<void> {
    await Promise.all([this.service.init(), this.mediapipe.init()]);
  }

  request(video: HTMLVideoElement, now: number): SkinMask | null {
    return this.service.request(video, now) ?? this.mediapipe.request(video, now);
  }

  async dispose(): Promise<void> {
    await Promise.all([this.service.dispose(), this.mediapipe.dispose()]);
  }
}
