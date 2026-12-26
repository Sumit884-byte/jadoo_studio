import type { ExportPresetId } from "../core/exportPresets";
import { gaussian } from "./smoothPath";

export interface Framing {
  /** Size of the saved file. */
  width: number;
  height: number;
  /** Part of the source shown in each frame, in source pixels. */
  cropWidth: number;
  cropHeight: number;
  /** Left and top edge of the crop by frame. */
  crops: { x: number; y: number }[];
  /** How much the crop is enlarged. 1 or less means no made-up detail. */
  enlarged: number;
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
const LONG_EDGE = 1920;
const SHORT_EDGE = 1080;
/** How calmly the vertical crop follows, in seconds. */
const FOLLOW_SECONDS = 0.6;

/** `subjects` is where the device is in each frame, in source pixels, or null when it is not there. */
export function planFraming(
  preset: ExportPresetId,
  sourceWidth: number,
  sourceHeight: number,
  subjects: ({ x: number; y: number } | null)[],
  fps: number,
): Framing {
  if (preset !== "mp4_vertical_9_16") {
    const k = Math.min(
      1,
      LONG_EDGE / Math.max(sourceWidth, sourceHeight),
      SHORT_EDGE / Math.min(sourceWidth, sourceHeight),
    );
    return {
      width: even(sourceWidth * k),
      height: even(sourceHeight * k),
      cropWidth: sourceWidth,
      cropHeight: sourceHeight,
      crops: subjects.map(() => ({ x: 0, y: 0 })),
      enlarged: 1,
    };
  }
  const tall = SHORT_EDGE / LONG_EDGE;
  const cropWidth = Math.min(sourceWidth, sourceHeight * tall);
  const cropHeight = cropWidth / tall;
  const follow = (pick: (p: { x: number; y: number }) => number, size: number, limit: number) => {
    const known = fill(subjects.map((s) => (s ? pick(s) : null)), limit / 2);
    // Clamp before smoothing too, so the crop eases to a stop at the edge of the frame.
    const starts = known.map((v) => Math.min(limit - size, Math.max(0, v - size / 2)));
    return gaussian(starts, fps * FOLLOW_SECONDS).map((v) => Math.min(limit - size, Math.max(0, v)));
  };
  const xs = follow((p) => p.x, cropWidth, sourceWidth);
  const ys = follow((p) => p.y, cropHeight, sourceHeight);
  return {
    width: SHORT_EDGE,
    height: LONG_EDGE,
    cropWidth,
    cropHeight,
    crops: xs.map((x, i) => ({ x, y: ys[i] })),
    enlarged: SHORT_EDGE / cropWidth,
  };
}

/** Straight lines across gaps, held flat at the ends. */
function fill(values: (number | null)[], fallback: number): number[] {
  const known = values.flatMap((v, i) => (v === null ? [] : [i]));
  if (known.length === 0) return values.map(() => fallback);
  let next = 0;
  return values.map((v, i) => {
    if (v !== null) return v;
    while (next < known.length && known[next] < i) next += 1;
    const b = known[next];
    const a = known[next - 1];
    if (a === undefined) return values[b]!;
    if (b === undefined) return values[a]!;
    return values[a]! + ((values[b]! - values[a]!) * (i - a)) / (b - a);
  });
}

/** One plain line about what was saved, for the person exporting. */
export function describeSaved(framing: Framing, extension: "mp4" | "webm"): string {
  const parts = [`${framing.width}×${framing.height} ${extension === "mp4" ? "MP4" : "WebM"}, no sound.`];
  if (extension === "webm") parts.push("This system cannot write H.264, so it is a WebM instead of an MP4.");
  if (framing.enlarged > 1.05) {
    parts.push(`The vertical crop was enlarged ${framing.enlarged.toFixed(1)}×, so it is softer than the original.`);
  } else if (framing.enlarged === 1 && Math.min(framing.width, framing.height) < SHORT_EDGE) {
    parts.push("The recording is smaller than 1080p, so it was kept at its own size.");
  }
  return parts.join(" ");
}

/** Cuts each finished frame to the chosen framing. */
export class FramePainter {
  readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly framing: Framing) {
    this.canvas.width = framing.width;
    this.canvas.height = framing.height;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available");
    ctx.imageSmoothingQuality = "high";
    this.ctx = ctx;
  }

  paint(frame: CanvasImageSource, index: number): HTMLCanvasElement {
    const { crops, cropWidth, cropHeight, width, height } = this.framing;
    this.ctx.drawImage(frame, crops[index].x, crops[index].y, cropWidth, cropHeight, 0, 0, width, height);
    return this.canvas;
  }
}
