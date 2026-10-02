import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

const WASM =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

let landmarker: PoseLandmarker | null = null;

async function create(delegate: "GPU" | "CPU"): Promise<PoseLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(WASM);
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
  });
}

export async function loadPose(): Promise<void> {
  if (landmarker) return;
  try {
    landmarker = await create("GPU");
  } catch {
    landmarker = await create("CPU");
  }
}

export function detectPose(video: HTMLVideoElement, timestamp: number) {
  if (!landmarker) return null;
  const result = landmarker.detectForVideo(video, timestamp);
  return result.landmarks[0] ?? null;
}

export function closePose(): void {
  landmarker?.close();
  landmarker = null;
}
