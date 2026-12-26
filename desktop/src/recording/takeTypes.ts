import type { HandProfile } from "../tracking/handProfile";
import type { PhoneAnchor } from "../tracking/phoneAnchor";
import type { HandLandmark, HandSide } from "../tracking/types";

export interface MotionSample {
  /** Milliseconds from the start of the take (video.currentTime * 1000). */
  timeMs: number;
  landmarks: HandLandmark[] | null;
  hands: HandLandmark[][];
  worldLandmarks?: HandLandmark[] | null;
  worldHands?: HandLandmark[][];
  handedness?: HandSide | null;
  phoneAnchor: PhoneAnchor | null;
  confidence: number;
}

export interface RecordedTake {
  id: string;
  startedAt: string;
  endedAt: string;
  mimeType: string;
  videoBlob: Blob;
  videoUrl: string;
  durationMs: number;
  motion: MotionSample[];
  motionSource: "live" | "post";
  handProfile: HandProfile | null;
  presetId: string;
}

export function revokeTake(take: RecordedTake): void {
  URL.revokeObjectURL(take.videoUrl);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // The Mac web view reads the file after this returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
