import type { HandTracker, HandTrackerOptions } from "./types";
import { MediaPipeHandTracker } from "./mediapipeHandTracker";
import { MockHandTracker } from "./mockHandTracker";

export async function createHandTracker(options: HandTrackerOptions): Promise<HandTracker> {
  const tracker = new MediaPipeHandTracker(options);
  try {
    await tracker.init();
    return tracker;
  } catch (err) {
    console.warn("MediaPipe hand tracker unavailable, using mock anchor:", err);
    const mock = new MockHandTracker(options);
    await mock.init();
    return mock;
  }
}
