import type { HandTrackingResult } from "../tracking/types";
import { pickRecorderMime } from "./recorderMime";
import type { MotionSample } from "./takeTypes";

export interface StoppedTake {
  blob: Blob;
  mimeType: string;
  motion: MotionSample[];
  durationMs: number;
}

export class TakeRecorder {
  private chunks: Blob[] = [];
  private recorder: MediaRecorder | null = null;
  private motion: MotionSample[] = [];
  private startedAt = 0;
  private mimeType = "";

  get recording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  start(stream: MediaStream): void {
    if (typeof MediaRecorder === "undefined") {
      throw new Error("This browser cannot record video");
    }
    if (this.recorder) throw new Error("Recorder already running");
    const mimeType = pickRecorderMime();
    this.mimeType = mimeType;
    this.chunks = [];
    this.motion = [];
    this.startedAt = performance.now();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000 })
      : new MediaRecorder(stream);
    this.mimeType = recorder.mimeType || mimeType || "video/webm";
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder = recorder;
    recorder.start(250);
  }

  pushMotion(result: HandTrackingResult): void {
    if (!this.recorder) return;
    this.motion.push({
      timeMs: Math.max(0, result.timestampMs - this.startedAt),
      landmarks: result.landmarks,
      hands: result.hands,
      worldLandmarks: result.worldLandmarks,
      worldHands: result.worldHands,
      handedness: result.handedness,
      phoneAnchor: result.phoneAnchor,
      confidence: result.confidence,
    });
  }

  stop(): Promise<StoppedTake> {
    const recorder = this.recorder;
    if (!recorder) return Promise.reject(new Error("Recorder is not running"));
    return new Promise((resolve, reject) => {
      recorder.onerror = () => {
        this.recorder = null;
        reject(new Error("Recording failed"));
      };
      recorder.onstop = () => {
        const durationMs = performance.now() - this.startedAt;
        const blob = new Blob(this.chunks, { type: this.mimeType });
        this.recorder = null;
        resolve({
          blob,
          mimeType: this.mimeType,
          motion: this.motion,
          durationMs,
        });
      };
      if (recorder.state === "recording") recorder.stop();
      else {
        this.recorder = null;
        reject(new Error("Recorder is not running"));
      }
    });
  }
}
