import { MediaPipeSkinSegmenter } from "./mediapipeSkinSegmenter";
import { ServiceMatteSegmenter } from "./serviceMatteSegmenter";
import type { FrameBox } from "./handBox";
import type { SkinMask } from "./skinMask";

/** Prefer the local/Render vision service; keep MediaPipe as a no-network fallback. */
export class HybridSkinSegmenter {
  private readonly service: ServiceMatteSegmenter;
  private readonly mediapipe = new MediaPipeSkinSegmenter();

  constructor(endpoint: string) {
    this.service = new ServiceMatteSegmenter(endpoint);
  }

  async init(): Promise<void> {
    await Promise.all([this.service.init(), this.mediapipe.init()]);
  }

  /** `box` is where the hand is; the service looks only there. */
  request(video: HTMLVideoElement, now: number, box?: FrameBox): SkinMask | null {
    return this.service.request(video, now, box) ?? this.mediapipe.request(video, now);
  }

  async dispose(): Promise<void> {
    await Promise.all([this.service.dispose(), this.mediapipe.dispose()]);
  }
}
