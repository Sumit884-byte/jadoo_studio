import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import { skinIndexFromLabels, type SkinMask } from "./skinMask";

const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const MODEL_PATH = `${import.meta.env.BASE_URL}models/selfie_multiclass_256x256.tflite`;
const MIN_INTERVAL_MS = 66;

export class MediaPipeSkinSegmenter {
  private segmenter: ImageSegmenter | null = null;
  private skinLabel = 2;
  private last: SkinMask | null = null;
  private lastAt = 0;
  private failed = false;

  async init(): Promise<void> {
    if (this.segmenter || this.failed) return;
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
      const common = {
        runningMode: "VIDEO" as const,
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      };
      try {
        this.segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: "GPU" },
          ...common,
        });
      } catch {
        this.segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" },
          ...common,
        });
      }
      this.skinLabel = skinIndexFromLabels(this.segmenter.getLabels());
    } catch {
      this.failed = true;
      this.segmenter = null;
    }
  }

  /** Reuse the last mask between runs so we do not stall the overlay rAF. */
  request(video: HTMLVideoElement, now: number): SkinMask | null {
    if (!this.segmenter || video.readyState < 2) return this.last;
    if (now - this.lastAt < MIN_INTERVAL_MS) return this.last;
    try {
      const result = this.segmenter.segmentForVideo(video, now);
      const masks = result.confidenceMasks ?? [];
      const picked = masks[this.skinLabel] ?? masks[2];
      if (picked) {
        const raw = picked.getAsFloat32Array();
        this.last = {
          data: new Float32Array(raw),
          width: picked.width,
          height: picked.height,
        };
        this.lastAt = now;
      }
      for (const mask of masks) mask.close();
    } catch {
      /* keep last */
    }
    return this.last;
  }

  ready(): boolean {
    return this.last !== null;
  }

  async dispose(): Promise<void> {
    this.segmenter?.close();
    this.segmenter = null;
    this.last = null;
  }
}
