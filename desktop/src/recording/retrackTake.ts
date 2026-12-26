import { createHandTracker } from "../tracking/createHandTracker";
import type { HandTrackerOptions } from "../tracking/types";
import type { MotionSample } from "./takeTypes";

/**
 * Replay a recorded take through the same on-device tracker.
 * Offline, so we can sample every presented frame instead of racing the live camera.
 */
export async function retrackTake(
  video: HTMLVideoElement,
  options: HandTrackerOptions,
  onProgress?: (ratio: number) => void,
  /** MediaRecorder WebM often reports an Infinity duration; use the recorder's clock instead. */
  fallbackDurationMs = 0,
): Promise<MotionSample[]> {
  const tracker = await createHandTracker(options);
  const samples: MotionSample[] = [];
  try {
    if (video.readyState < 1) {
      await new Promise<void>((resolve, reject) => {
        const onReady = () => resolve();
        const onError = () => reject(new Error("Could not load the take"));
        video.addEventListener("loadedmetadata", onReady, { once: true });
        video.addEventListener("error", onError, { once: true });
      });
    }
    video.currentTime = 0;
    video.playbackRate = 1;
    video.muted = true;
    await video.play();

    await new Promise<void>((resolve, reject) => {
      const detach = () => {
        video.removeEventListener("ended", finish);
        video.removeEventListener("pause", finish);
        video.removeEventListener("error", onError);
      };
      const finish = () => {
        detach();
        resolve();
      };
      const onError = () => {
        detach();
        reject(new Error("Could not play the take for analysis"));
      };

      const collect = async (now: number) => {
        if (video.ended || video.paused) return;
        const result = await tracker.processFrame(video, now);
        const timeMs = video.currentTime * 1000;
        samples.push({
          timeMs,
          landmarks: result.landmarks,
          hands: result.hands,
          worldLandmarks: result.worldLandmarks,
          worldHands: result.worldHands,
          handedness: result.handedness,
          phoneAnchor: result.phoneAnchor,
          confidence: result.confidence,
        });
        const duration = Number.isFinite(video.duration) ? video.duration : fallbackDurationMs / 1000;
        if (duration > 0) {
          onProgress?.(Math.min(1, video.currentTime / duration));
        }
        if ("requestVideoFrameCallback" in video) {
          video.requestVideoFrameCallback((ts) => {
            void collect(ts);
          });
        } else {
          window.setTimeout(() => void collect(performance.now()), 33);
        }
      };

      video.addEventListener("ended", finish);
      // A caller that pauses the take (cancel) must still release the tracker.
      video.addEventListener("pause", finish);
      video.addEventListener("error", onError);
      if ("requestVideoFrameCallback" in video) {
        video.requestVideoFrameCallback((ts) => {
          void collect(ts);
        });
      } else {
        void collect(performance.now());
      }
    });
  } finally {
    video.pause();
    await tracker.dispose();
  }
  onProgress?.(1);
  return samples;
}
