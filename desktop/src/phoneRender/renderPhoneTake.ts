import { analyzeCameraLook, blendCameraLook, type CameraLook } from "../camera/cameraMatch";
import { analyzeRoomLight, blendRoomLight, type RoomLight } from "../camera/roomLight";
import {
  createScene,
  disposeScene,
  fitCamera,
  paintScreen,
  posePhone,
  renderPhoneFrame,
  type PhoneScene,
} from "../components/phoneScene";
import type { ExportPresetId } from "../core/exportPresets";
import type { PhoneOverlayMode } from "../core/settings";
import { quadBounds, type Quad } from "../deviceSwap/geometry";
import { sampleDepth } from "../deviceSwap/occlusion";
import { depthAvailable, FrameSource, makeCanvas, requestDepth, type ExportResult } from "../deviceSwap/swapEngine";
import { breathe, encodeVideo, ExportCancelled } from "../export/encodeVideo";
import { describeSaved, FramePainter, planFraming } from "../export/framing";
import { trackingAt } from "../recording/motionPlayback";
import type { MotionSample } from "../recording/takeTypes";
import { ColorModel, contactShadow, fingerMatte, sampleMask } from "../tracking/edgeMatte";
import { fingerSizeRef } from "../tracking/frontFingers";
import { handBox, type FrameBox } from "../tracking/handBox";
import type { HandProfile } from "../tracking/handProfile";
import { MediaPipeHandTracker } from "../tracking/mediapipeHandTracker";
import { MediaPipeSkinSegmenter } from "../tracking/mediapipeSkinSegmenter";
import { landmarksToPhoneAnchor, type PhoneAnchor } from "../tracking/phoneAnchor";
import { PHONE_HEIGHT_RATIO } from "../tracking/phoneBounds";
import { imageDataToSkinMask, type SkinMask } from "../tracking/skinMask";
import type { HandLandmark, HandSide } from "../tracking/types";
import { resolveVisionBase } from "../tracking/visionEndpoint";
import { ALL_FINGERS, fingerEvidence, planFrontFingers, type FingerEvidence } from "./fingerOrder";
import { shutterPoses, smoothPoses, type PathPose } from "./posePath";

const LIGHT_W = 64;
const LIGHT_H = 36;
const PATCH = 128;
/** Finger edges are solved in a box around the phone and its soft shadow, at most this many pixels on its long side. */
const MATTE_EDGE = 640;
const SHADOW = 0.36;
/** Share of each new reading mixed in, so exposure flicker does not reach the phone. */
const LIGHT_EASE = 0.12;

export interface PhoneTakeJob {
  videoUrl: string;
  durationMs: number;
  /** Saved motion, used only if the hand tracker cannot start. */
  motion: MotionSample[];
  handProfile: HandProfile | null;
  overlayMode: PhoneOverlayMode;
  watermark: boolean;
  visionEndpoint: string;
  preset: ExportPresetId;
}

export interface PhoneTakeProgress {
  phase: "hand" | "fingers" | "rendering";
  ratio: number;
}

interface HandFrame {
  landmarks: HandLandmark[];
  worldLandmarks: HandLandmark[] | null;
  handedness: HandSide | null;
}

/** Hands on exactly the frames that will be drawn; the saved motion can be a frame off. */
async function trackHands(
  source: FrameSource,
  job: PhoneTakeJob,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<(HandFrame | null)[]> {
  const tracker = new MediaPipeHandTracker({
    maxFps: 60,
    smoothingStrength: 0,
    numHands: 2,
    handProfile: job.handProfile,
    overlayMode: job.overlayMode,
  });
  try {
    await tracker.init();
  } catch {
    await tracker.dispose();
    return Array.from({ length: source.count }, (_, i) => {
      const saved = trackingAt(job.motion, source.timeOf(i) * 1000);
      return saved?.landmarks
        ? { landmarks: saved.landmarks, worldLandmarks: saved.worldLandmarks, handedness: saved.handedness }
        : null;
    });
  }
  const frames: (HandFrame | null)[] = [];
  let previous: HandLandmark[] | null = null;
  try {
    for (let i = 0; i < source.count; i += 1) {
      if (signal.aborted) throw new ExportCancelled();
      await source.seek(i);
      const r = await tracker.processFrame(source.element, Math.round(((i + 1) * 1000) / source.fps));
      // The live tracker repeats its last hand through short misses. Here a miss is filled from both sides.
      const fresh = r.landmarks && r.landmarks !== previous;
      frames.push(
        fresh ? { landmarks: r.landmarks!, worldLandmarks: r.worldLandmarks, handedness: r.handedness } : null,
      );
      previous = r.landmarks;
      onProgress((i + 1) / source.count);
      if (i % 4 === 3) await breathe();
    }
  } finally {
    await tracker.dispose();
  }
  return frames;
}

export function planPath(
  hands: (HandFrame | null)[],
  job: Pick<PhoneTakeJob, "handProfile" | "overlayMode">,
  source: Pick<FrameSource, "width" | "height" | "fps">,
): (PathPose | null)[] {
  const solve = (holding: boolean) =>
    hands.map((h) =>
      h
        ? landmarksToPhoneAnchor(h.landmarks, job.handProfile, {
            worldLandmarks: h.worldLandmarks,
            handedness: h.handedness,
            overlayMode: job.overlayMode,
            aspect: source.width / source.height,
            holding,
          })
        : null,
    );
  return smoothPoses(solve(true), source.fps, solve(false).map((a) => a !== null));
}

/** Landmarks for every frame of a grip, with short misses filled in between their neighbours. */
export function fillLandmarks(frames: (HandFrame | null)[], poses: (PathPose | null)[]): (HandLandmark[] | null)[] {
  const usable = frames.flatMap((f, i) => (f && poses[i] ? [i] : []));
  return poses.map((pose, i) => {
    if (!pose) return null;
    if (frames[i]) return frames[i]!.landmarks;
    const before = usable.filter((k) => k < i).pop();
    const after = usable.find((k) => k > i);
    const a = before === undefined ? null : frames[before]!.landmarks;
    const b = after === undefined ? null : frames[after]!.landmarks;
    if (!a || !b) return a ?? b;
    const t = (i - before!) / (after! - before!);
    return a.map((p, k) => ({
      x: p.x + (b[k].x - p.x) * t,
      y: p.y + (b[k].y - p.y) * t,
      z: p.z + (b[k].z - p.z) * t,
    }));
  });
}

/** The phone's outline in frame pixels. */
export function phoneQuad(anchor: PhoneAnchor, width: number, height: number, grow = 1): Quad {
  const hw = (anchor.scale * width * grow) / 2;
  const hh = hw * PHONE_HEIGHT_RATIO;
  const c = Math.cos(anchor.rotationRad);
  const s = Math.sin(anchor.rotationRad);
  const at = (x: number, y: number) => ({
    x: anchor.x * width + x * c - y * s,
    y: anchor.y * height + x * s + y * c,
  });
  return [at(-hw, -hh), at(hw, -hh), at(hw, hh), at(-hw, hh)];
}

async function visionReady(endpoint: string): Promise<boolean> {
  try {
    const res = await fetch(`${resolveVisionBase(endpoint)}/health`);
    return res.ok && ((await res.json()) as { ok?: boolean }).ok !== false;
  } catch {
    return false;
  }
}

async function requestMatte(source: FrameSource, box: FrameBox, endpoint: string): Promise<SkinMask> {
  const { width, height } = source.workCanvas;
  const res = await fetch(`${resolveVisionBase(endpoint)}/v1/matte`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: await source.crop({ x: box.x * width, y: box.y * height, width: box.width * width, height: box.height * height }, 1024),
  });
  if (!res.ok) throw new Error(`Hand cutout service answered ${res.status}`);
  const png = await createImageBitmap(await res.blob());
  const { ctx } = makeCanvas(png.width, png.height);
  ctx.drawImage(png, 0, 0);
  const mask = imageDataToSkinMask(ctx.getImageData(0, 0, png.width, png.height));
  png.close();
  return { ...mask, box };
}

/** Looks through the whole grip to settle which fingers lie over the phone. */
export async function orderFingers(
  source: FrameSource,
  path: (PathPose | null)[],
  landmarks: (HandLandmark[] | null)[],
  depth: string | null,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<(number[] | null)[]> {
  const aspect = source.width / source.height;
  const { width, height } = source.workCanvas;
  const evidence: (FingerEvidence | null)[] = [];
  for (let i = 0; i < path.length; i += 1) {
    if (signal.aborted) throw new ExportCancelled();
    const pose = path[i];
    const hand = landmarks[i];
    if (!pose || !hand) {
      evidence.push(null);
      continue;
    }
    let depthAt: ((lm: HandLandmark) => number) | null = null;
    if (depth !== null) {
      await source.seek(i);
      const b = handBox(hand, pose.anchor, aspect);
      const [l, t, r, m] = [b.x * width, b.y * height, (b.x + b.width) * width, (b.y + b.height) * height];
      const map = await requestDepth(source, [{ x: l, y: t }, { x: r, y: t }, { x: r, y: m }, { x: l, y: m }], depth);
      depthAt = (lm) => sampleDepth(map, lm.x * width, lm.y * height);
    }
    evidence.push(fingerEvidence(hand, pose.anchor, aspect, depthAt));
    onProgress((i + 1) / path.length);
  }
  return planFrontFingers(evidence, source.fps);
}

export class PhoneTakeRenderer {
  private readonly scene: PhoneScene;
  private readonly aspect: number;
  private readonly out;
  private readonly layer;
  private readonly single;
  private readonly small = makeCanvas(1, 1);
  private readonly room = makeCanvas(LIGHT_W, LIGHT_H);
  private readonly colors = new ColorModel();
  private light: RoomLight | null = null;
  private look: CameraLook | null = null;

  constructor(
    private readonly source: FrameSource,
    private readonly job: PhoneTakeJob,
    private readonly path: (PathPose | null)[],
    private readonly landmarks: (HandLandmark[] | null)[],
    private readonly fingers: (number[] | null)[],
    /** Null when the cutout service answers; otherwise the weaker built-in one. */
    private readonly skin: MediaPipeSkinSegmenter | null,
  ) {
    const scene = createScene(1);
    if (!scene) throw new Error("3D drawing is not available here");
    this.scene = scene;
    this.aspect = fitCamera(scene, source.width, source.height);
    this.out = makeCanvas(source.width, source.height);
    this.layer = makeCanvas(source.width, source.height);
    this.single = makeCanvas(source.width, source.height);
    // One clock for the whole video: the minute must not change halfway through.
    paintScreen(scene.screenCtx, job.watermark);
    scene.screenTexture.needsUpdate = true;
  }

  dispose(): void {
    disposeScene(this.scene);
  }

  /** Finish the frame the source is parked on. */
  async render(index: number): Promise<HTMLCanvasElement> {
    const { source, out, layer, path } = this;
    out.ctx.drawImage(source.canvas, 0, 0);
    const pose = path[index];
    const hand = this.landmarks[index];
    const weights = this.fingers[index];
    if (!pose || !hand || !weights) return out.canvas;
    this.measure(pose.anchor);
    this.drawPhone(index);
    await this.cutFingers(index, pose.anchor, hand, weights);
    out.ctx.globalAlpha = pose.opacity;
    out.ctx.drawImage(layer.canvas, 0, 0);
    out.ctx.globalAlpha = 1;
    return out.canvas;
  }

  private measure(anchor: PhoneAnchor): void {
    const { source, room } = this;
    room.ctx.globalAlpha = this.light ? LIGHT_EASE : 1;
    room.ctx.drawImage(source.workCanvas, 0, 0, LIGHT_W, LIGHT_H);
    room.ctx.globalAlpha = 1;
    const pixels = room.ctx.getImageData(0, 0, LIGHT_W, LIGHT_H).data;
    const light = analyzeRoomLight(pixels, LIGHT_W, LIGHT_H);
    this.light = this.light ? blendRoomLight(this.light, light, LIGHT_EASE) : light;
    const look = analyzeCameraLook(source.patches(phoneQuad(anchor, source.width, source.height)), PATCH, pixels);
    this.look = this.look ? blendCameraLook(this.look, look, LIGHT_EASE) : look;
  }

  private drawPhone(index: number): void {
    const { scene, layer, single, source, job } = this;
    const poses = shutterPoses(this.path, index, source.width);
    layer.ctx.clearRect(0, 0, source.width, source.height);
    poses.forEach((anchor, k) => {
      posePhone(scene, anchor, this.aspect, job.overlayMode);
      renderPhoneFrame(scene, this.light!, this.look!, this.room.canvas, source.timeOf(index));
      if (poses.length === 1) {
        layer.ctx.drawImage(scene.renderer.domElement, 0, 0);
        return;
      }
      // Running average: each pose replaces 1/(k+1) of what is there, transparency included.
      const share = 1 / (k + 1);
      single.ctx.globalCompositeOperation = "copy";
      single.ctx.globalAlpha = share;
      single.ctx.drawImage(scene.renderer.domElement, 0, 0);
      layer.ctx.globalCompositeOperation = "destination-out";
      layer.ctx.fillStyle = `rgba(0,0,0,${share})`;
      layer.ctx.fillRect(0, 0, source.width, source.height);
      layer.ctx.globalCompositeOperation = "lighter";
      layer.ctx.drawImage(single.canvas, 0, 0);
      layer.ctx.globalCompositeOperation = "source-over";
    });
  }

  private async cutFingers(index: number, anchor: PhoneAnchor, hand: HandLandmark[], weights: number[]): Promise<void> {
    if (weights.every((w) => w === 0)) return;
    const { source, layer, small, job } = this;
    const { width, height } = source;
    const b = quadBounds(phoneQuad(anchor, width, height, 1.4), width, height);
    const x0 = Math.max(0, Math.floor(b.x0));
    const y0 = Math.max(0, Math.floor(b.y0));
    const bw = Math.min(width, Math.ceil(b.x1)) - x0;
    const bh = Math.min(height, Math.ceil(b.y1)) - y0;
    if (bw < 8 || bh < 8) return;

    const person = this.skin
      ? this.skin.request(source.element, (index + 1) * 100)
      : await requestMatte(source, handBox(hand, anchor, this.aspect), job.visionEndpoint);

    const k = Math.min(1, MATTE_EDGE / Math.max(bw, bh));
    const sw = Math.round(bw * k);
    const sh = Math.round(bh * k);
    small.canvas.width = sw;
    small.canvas.height = sh;
    small.ctx.drawImage(source.canvas, x0, y0, bw, bh, 0, 0, sw, sh);
    const image = small.ctx.getImageData(0, 0, sw, sh);
    const px = (i: number) => ({ x: (hand[i].x * width - x0) * k, y: (hand[i].y * height - y0) * k });
    const palm = Math.hypot(px(5).x - px(17).x, px(5).y - px(17).y);
    const size = fingerSizeRef(palm, anchor.scale * width * k);
    const matte = fingerMatte({
      colors: this.colors,
      image,
      fingers: ALL_FINGERS.flatMap((spec, i) =>
        weights[i] > 0
          ? [{ points: spec.joints.map(px), radii: spec.radii.map((r) => Math.max(1.5, r * size)), weight: weights[i] }]
          : [],
      ),
      personAt: person ? (x, y) => sampleMask(person, (x / k + x0) / width, (y / k + y0) / height) : null,
    });
    const shade = contactShadow(matte, sw, sh, anchor.scale * width * k * 0.045);
    const stamp = (alpha: Float32Array, strength: number, mode: GlobalCompositeOperation) => {
      for (let i = 0; i < alpha.length; i += 1) {
        image.data[i * 4] = 0;
        image.data[i * 4 + 1] = 0;
        image.data[i * 4 + 2] = 0;
        image.data[i * 4 + 3] = alpha[i] * strength * 255;
      }
      small.ctx.putImageData(image, 0, 0);
      layer.ctx.globalCompositeOperation = mode;
      layer.ctx.imageSmoothingQuality = "high";
      layer.ctx.drawImage(small.canvas, x0, y0, bw, bh);
      layer.ctx.globalCompositeOperation = "source-over";
    };
    stamp(shade, SHADOW, "source-atop");
    // Cutting the phone away leaves the real video pixels, so finger edges are never redrawn.
    stamp(matte, 1, "destination-out");
  }
}

/** Renders a take with the virtual phone, one exact frame at a time. Not mirrored, like the raw take. */
export async function exportPhoneTake(
  job: PhoneTakeJob,
  onProgress: (p: PhoneTakeProgress, frame: HTMLCanvasElement | null) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  const source = await FrameSource.open(job.videoUrl, job.durationMs);
  let skin: MediaPipeSkinSegmenter | null = null;
  let renderer: PhoneTakeRenderer | null = null;
  try {
    const [matte, depth] = await Promise.all([visionReady(job.visionEndpoint), depthAvailable(job.visionEndpoint)]);
    if (!matte) {
      skin = new MediaPipeSkinSegmenter();
      await skin.init();
    }
    const hands = await trackHands(source, job, (ratio) => onProgress({ phase: "hand", ratio }, null), signal);
    const path = planPath(hands, job, source);
    if (path.every((p) => !p)) {
      throw new Error("No phone grip was found in this take, so there is nowhere to put the phone.");
    }
    const framing = planFraming(
      job.preset,
      source.width,
      source.height,
      path.map((p) => (p ? { x: p.anchor.x * source.width, y: p.anchor.y * source.height } : null)),
      source.fps,
    );
    const painter = new FramePainter(framing);
    const landmarks = fillLandmarks(hands, path);
    const fingers = await orderFingers(
      source,
      path,
      landmarks,
      depth ? job.visionEndpoint : null,
      (ratio) => onProgress({ phase: "fingers", ratio }, null),
      signal,
    );
    renderer = new PhoneTakeRenderer(source, job, path, landmarks, fingers, skin);
    const drawing = renderer;
    const video = await encodeVideo({
      width: framing.width,
      height: framing.height,
      fps: source.fps,
      count: source.count,
      signal,
      draw: async (i) => {
        await source.seek(i);
        const frame = painter.paint(await drawing.render(i), i);
        onProgress({ phase: "rendering", ratio: (i + 1) / source.count }, frame);
        return frame;
      },
    });
    const notes = [describeSaved(framing, video.extension)];
    if (!matte) notes.push("The hand cutout service was off, so finger edges are rougher than they could be.");
    else if (!depth) notes.push("The depth model was off, so only the thumb and pinky can be in front of the phone.");
    return { ...video, note: notes.join(" ") };
  } finally {
    renderer?.dispose();
    await skin?.dispose();
    source.dispose();
  }
}
