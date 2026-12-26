import { analyzeCameraLook } from "../camera/cameraMatch";
import { resolveVisionBase } from "../tracking/visionEndpoint";
import { compositeDevice, measureScene, prepareTexture, type SceneLook, type SwapLook } from "./composite";
import type { Pixels } from "./deviceImage";
import { inflateQuad, isConvexQuad, quadBounds, scaleQuad, type Quad } from "./geometry";
import { frontMask, type DepthMap, type FrameImage } from "./occlusion";
import { PlanarTracker, toGray, type Gray } from "./planarTracker";
import { blendTracks, fpsFromTimes, type TrackedFrame } from "./trackPlan";
import { encodeVideo, breathe, ExportCancelled } from "../export/encodeVideo";
import { describeSaved, FramePainter, planFraming } from "../export/framing";
import type { ExportPresetId } from "../core/exportPresets";

export const MAX_SWAP_SECONDS = 20;
/** Tracking and hand edges run at this size; the picture itself stays full resolution. */
const WORK_EDGE = 960;
const MAX_OUTPUT_EDGE = 1920;
/** Native-resolution squares read around the device for grain and edge softness. */
const PATCH = 128;

export { ExportCancelled as SwapCancelled };

export interface SwapProgress {
  phase: "tracking" | "rendering";
  ratio: number;
}

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available");
  return { canvas, ctx };
}

function once(video: HTMLVideoElement, event: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fail?: Error) => {
      window.clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", bad);
      if (fail) reject(fail);
      else resolve();
    };
    const ok = () => done();
    const bad = () => done(new Error("Could not read this video"));
    const timer = window.setTimeout(() => done(new Error("The video stopped responding")), ms);
    video.addEventListener(event, ok, { once: true });
    video.addEventListener("error", bad, { once: true });
  });
}

/** Even frame grid over a video, read by seeking. */
export class FrameSource {
  readonly width: number;
  readonly height: number;
  readonly workScale: number;
  private readonly full;
  private readonly work;
  private at = -1;

  private constructor(
    private readonly video: HTMLVideoElement,
    readonly fps: number,
    readonly count: number,
  ) {
    const k = Math.min(1, MAX_OUTPUT_EDGE / Math.max(video.videoWidth, video.videoHeight));
    // Encoders need even sides.
    this.width = Math.round((video.videoWidth * k) / 2) * 2;
    this.height = Math.round((video.videoHeight * k) / 2) * 2;
    this.workScale = Math.min(1, WORK_EDGE / Math.max(this.width, this.height));
    this.full = makeCanvas(this.width, this.height);
    this.work = makeCanvas(Math.round(this.width * this.workScale), Math.round(this.height * this.workScale));
  }

  static async open(url: string, fallbackMs: number): Promise<FrameSource> {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const loaded = once(video, "loadeddata", 15000);
    video.src = url;
    await loaded;
    const fps = await FrameSource.measureFps(video);
    const seconds = await FrameSource.measureSeconds(video, fallbackMs);
    const count = Math.max(1, Math.floor(Math.min(seconds, MAX_SWAP_SECONDS) * fps));
    return new FrameSource(video, fps, count);
  }

  /** MediaRecorder WebM reports an Infinity duration until it has been read to the end. */
  private static async measureSeconds(video: HTMLVideoElement, fallbackMs: number): Promise<number> {
    if (Number.isFinite(video.duration)) return video.duration;
    try {
      const wait = once(video, "seeked");
      video.currentTime = 1e7;
      await wait;
      if (Number.isFinite(video.duration)) return video.duration;
      if (video.currentTime > 0 && video.currentTime < 1e6) return video.currentTime;
    } catch {
      /* fall through to the recorder's clock */
    }
    if (fallbackMs > 0) return fallbackMs / 1000;
    throw new Error("Could not tell how long this video is");
  }

  private static async measureFps(video: HTMLVideoElement): Promise<number> {
    if (!("requestVideoFrameCallback" in video)) return 30;
    const times: number[] = [];
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 1500);
      const tick = (_: number, meta: { mediaTime: number }) => {
        times.push(meta.mediaTime);
        if (times.length >= 14) {
          window.clearTimeout(timer);
          resolve();
        } else video.requestVideoFrameCallback(tick);
      };
      video.requestVideoFrameCallback(tick);
      void video.play().catch(() => resolve());
    });
    video.pause();
    return fpsFromTimes(times);
  }

  /** The parked video, for trackers that read video elements. */
  get element(): HTMLVideoElement {
    return this.video;
  }

  /** The current frame at output size. Do not draw on it. */
  get canvas(): HTMLCanvasElement {
    return this.full.canvas;
  }

  get workCanvas(): HTMLCanvasElement {
    return this.work.canvas;
  }

  timeOf(index: number): number {
    return index / this.fps;
  }

  async seek(index: number): Promise<void> {
    if (index === this.at) return;
    const wait = once(this.video, "seeked");
    this.video.currentTime = (index + 0.5) / this.fps;
    await wait;
    this.full.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    this.work.ctx.drawImage(this.full.canvas, 0, 0, this.work.canvas.width, this.work.canvas.height);
    this.at = index;
  }

  fullImage(): ImageData {
    return this.full.ctx.getImageData(0, 0, this.width, this.height);
  }

  workImage(): ImageData {
    return this.work.ctx.getImageData(0, 0, this.work.canvas.width, this.work.canvas.height);
  }

  patches(quad: Quad): Uint8ClampedArray[] {
    const clampTo = (v: number, max: number) => Math.round(Math.min(Math.max(0, max - PATCH), Math.max(0, v - PATCH / 2)));
    return [...quad, ...inflateQuad(quad, 1.35)].map(
      (p) => this.full.ctx.getImageData(clampTo(p.x, this.width), clampTo(p.y, this.height), PATCH, PATCH).data,
    );
  }

  /** JPEG of a box given in working pixels, cut from the full frame. */
  async crop(box: { x: number; y: number; width: number; height: number }, maxEdge = 640): Promise<Blob> {
    const s = 1 / this.workScale;
    const k = Math.min(1, maxEdge / (Math.max(box.width, box.height) * s));
    const { canvas, ctx } = makeCanvas(Math.max(32, Math.round(box.width * s * k)), Math.max(32, Math.round(box.height * s * k)));
    ctx.drawImage(this.full.canvas, box.x * s, box.y * s, box.width * s, box.height * s, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the frame"))), "image/jpeg", 0.92),
    );
  }

  dispose(): void {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }
}

export interface VisionFeatures {
  depth: boolean;
  deviceFinder: boolean;
  /** A Nebius key is set, so one frame can be sent for look suggestions when asked. */
  lookAssistant: boolean;
}

export async function visionFeatures(endpoint: string): Promise<VisionFeatures> {
  try {
    const res = await fetch(`${resolveVisionBase(endpoint)}/health`);
    const json = (await res.json()) as { depth?: boolean; device_finder?: boolean; look_assistant?: boolean };
    return {
      depth: res.ok && json.depth === true,
      deviceFinder: res.ok && json.device_finder === true,
      lookAssistant: res.ok && json.look_assistant === true,
    };
  } catch {
    return { depth: false, deviceFinder: false, lookAssistant: false };
  }
}

export async function depthAvailable(endpoint: string): Promise<boolean> {
  return (await visionFeatures(endpoint)).depth;
}

/** Fractions of the frame to frame pixels. Null when the service was unsure or sent nonsense. */
export function quadFromReply(reply: unknown, width: number, height: number): Quad | null {
  const { found, quad } = (reply ?? {}) as { found?: boolean; quad?: unknown };
  if (found !== true || !Array.isArray(quad) || quad.length !== 4) return null;
  const points = quad.map((p: unknown) =>
    Array.isArray(p) ? { x: Number(p[0]) * width, y: Number(p[1]) * height } : { x: NaN, y: NaN },
  ) as Quad;
  return points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) && isConvexQuad(points) ? points : null;
}

const LOOK_KEYS = ["brightness", "reflections", "roundness", "cover"] as const;

/** Null unless every setting is a real number. The service already holds them inside the slider ranges. */
export function lookFromReply(reply: unknown): { look: SwapLook; reason: string } | null {
  const { look, reason } = (reply ?? {}) as { look?: Record<string, unknown>; reason?: unknown };
  if (!look || !LOOK_KEYS.every((key) => typeof look[key] === "number" && Number.isFinite(look[key]))) return null;
  const [brightness, reflections, roundness, cover] = LOOK_KEYS.map((key) => look[key] as number);
  return { look: { brightness, reflections, roundness, cover }, reason: typeof reason === "string" ? reason : "" };
}

/** Sends one finished frame to Nebius through the vision service and returns better settings. */
export async function askForLook(
  canvas: HTMLCanvasElement,
  wish: string,
  look: SwapLook,
  endpoint: string,
): Promise<{ look: SwapLook; reason: string }> {
  const small = document.createElement("canvas");
  const k = Math.min(1, 1024 / Math.max(canvas.width, canvas.height));
  small.width = Math.round(canvas.width * k);
  small.height = Math.round(canvas.height * k);
  small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
  const res = await fetch(`${resolveVisionBase(endpoint)}/v1/look`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: small.toDataURL("image/jpeg", 0.88).split(",")[1], wish, look }),
  });
  const json = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  if (!res.ok) throw new Error(typeof json?.detail === "string" ? json.detail : `The look assistant answered ${res.status}.`);
  const found = lookFromReply(json);
  if (!found) throw new Error("The look assistant sent an unexpected reply. Try again.");
  return found;
}

/** Corners of the phone in the frame the source is parked on, in full-frame pixels. */
export async function findDevice(source: FrameSource, endpoint: string): Promise<Quad | null> {
  const frame = { x: 0, y: 0, width: source.workCanvas.width, height: source.workCanvas.height };
  const res = await fetch(`${resolveVisionBase(endpoint)}/v1/device`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: await source.crop(frame, 1280),
  });
  if (!res.ok) throw new Error(`The phone finder answered ${res.status}. Mark the corners by hand.`);
  return quadFromReply(await res.json(), source.width, source.height);
}

export async function requestDepth(source: FrameSource, quad: Quad, endpoint: string): Promise<DepthMap> {
  const w = source.width * source.workScale;
  const h = source.height * source.workScale;
  const b = quadBounds(inflateQuad(quad, 1.5), w, h);
  const box = { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 };
  const res = await fetch(`${resolveVisionBase(endpoint)}/v1/depth?raw=1`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: await source.crop(box),
  });
  if (!res.ok) throw new Error(`Depth service answered ${res.status}`);
  const width = Number(res.headers.get("X-Depth-Width"));
  const height = Number(res.headers.get("X-Depth-Height"));
  const data = new Uint16Array(await res.arrayBuffer());
  if (!width || !height || data.length !== width * height) throw new Error("Depth service sent an unexpected reply");
  return { data, width, height, box };
}

export interface SwapJob {
  source: FrameSource;
  /** Marked corners by frame index, in full-frame pixels. */
  marks: Map<number, Quad>;
  device: Pixels;
  look: SwapLook;
  endpoint: string;
  /** False when the depth service is off: the device is then drawn over the hand. */
  useDepth: boolean;
}

export async function trackDevice(
  source: FrameSource,
  marks: Map<number, Quad>,
  onProgress: (p: SwapProgress) => void,
  signal: AbortSignal,
): Promise<TrackedFrame[]> {
  const keys = [...marks.keys()].filter((k) => k < source.count).sort((a, b) => a - b);
  if (keys.length === 0) throw new Error("Mark the device's corners first");
  const k = source.workScale;
  const forward: (TrackedFrame | undefined)[] = new Array(source.count);
  const backward: (TrackedFrame | undefined)[] = new Array(source.count);
  const total = keys[0] + (source.count - 1 - keys[0]) + (keys[keys.length - 1] - keys[0]);
  let done = 0;
  const run = async (from: number, to: number, out: (TrackedFrame | undefined)[]) => {
    await source.seek(from);
    const quad = scaleQuad(marks.get(from)!, k);
    if (!isConvexQuad(quad)) throw new Error("The marked corners cross over. Drag them back into a box.");
    const tracker = new PlanarTracker(toGray(source.workImage()) as Gray, quad);
    out[from] = { quad: scaleQuad(quad, 1 / k), confidence: 1 };
    const dir = Math.sign(to - from);
    for (let i = from + dir; dir !== 0 && i !== to + dir; i += dir) {
      if (signal.aborted) throw new ExportCancelled();
      await source.seek(i);
      const step = tracker.step(toGray(source.workImage()));
      out[i] = { quad: scaleQuad(step.quad, 1 / k), confidence: step.confidence };
      done += 1;
      onProgress({ phase: "tracking", ratio: done / Math.max(1, total) });
      if (done % 4 === 0) await breathe();
    }
  };
  for (let n = 0; n < keys.length; n += 1) {
    await run(keys[n], n + 1 < keys.length ? keys[n + 1] : source.count - 1, forward);
    // The next key's own start overwrites the end of this run, which is what we want.
    await run(keys[n], n > 0 ? keys[n - 1] : 0, backward);
  }
  return Array.from({ length: source.count }, (_, i) => {
    const mark = marks.get(i);
    if (mark) return { quad: mark, confidence: 1 };
    const prev = keys.filter((x) => x < i).pop();
    const next = keys.find((x) => x > i);
    if (prev === undefined) return backward[i]!;
    if (next === undefined) return forward[i]!;
    return blendTracks(forward[i]!, backward[i]!, (i - prev) / (next - prev));
  });
}

export class SwapRenderer {
  private scene: SceneLook | null = null;
  private texture: Pixels | null = null;
  private textureWidth = 0;

  constructor(private readonly job: SwapJob) {}

  /** Swap the device into the frame the source is parked on. */
  async render(index: number, quad: Quad, previous: Quad | null): Promise<ImageData> {
    const { source, look, device, endpoint, useDepth } = this.job;
    const frame = source.fullImage();
    if (!this.scene) {
      const patches = source.patches(quad);
      this.scene = measureScene(frame, quad, analyzeCameraLook(patches, PATCH, source.workImage().data));
    }
    // Rebuild only when the device's size really changed, or the picture would shimmer.
    const wide = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    if (!this.texture || Math.abs(wide / this.textureWidth - 1) > 0.25) {
      this.texture = prepareTexture(device, quad, this.scene.softness);
      this.textureWidth = wide;
    }
    const workQuad = scaleQuad(quad, source.workScale);
    const mask = useDepth
      ? frontMask(source.workImage() as FrameImage, await requestDepth(source, workQuad, endpoint), workQuad)
      : null;
    compositeDevice({
      frame,
      texture: this.texture,
      quad,
      previous,
      mask,
      maskScale: source.workScale,
      scene: this.scene,
      look,
      frameIndex: index,
    });
    return frame;
  }
}

export interface ExportResult {
  blob: Blob;
  extension: "mp4" | "webm";
  /** What was saved, in plain words. */
  note: string;
}

export async function exportSwap(
  job: SwapJob,
  track: TrackedFrame[],
  preset: ExportPresetId,
  onProgress: (p: SwapProgress, frame: ImageData) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  const { source } = job;
  const centers = track.map(({ quad }) => ({
    x: quad.reduce((n, p) => n + p.x, 0) / 4,
    y: quad.reduce((n, p) => n + p.y, 0) / 4,
  }));
  const framing = planFraming(preset, source.width, source.height, centers, source.fps);
  const painter = new FramePainter(framing);
  const finished = makeCanvas(source.width, source.height);
  const renderer = new SwapRenderer(job);
  const video = await encodeVideo({
    width: framing.width,
    height: framing.height,
    fps: source.fps,
    count: track.length,
    signal,
    draw: async (i) => {
      await source.seek(i);
      const image = await renderer.render(i, track[i].quad, i > 0 ? track[i - 1].quad : null);
      finished.ctx.putImageData(image, 0, 0);
      onProgress({ phase: "rendering", ratio: (i + 1) / track.length }, image);
      return painter.paint(finished.canvas, i);
    },
  });
  return { ...video, note: describeSaved(framing, video.extension) };
}
