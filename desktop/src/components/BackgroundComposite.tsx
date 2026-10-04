import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { mixMask, subtractPlate } from "../camera/backgroundSubtract";
import { drawVideoCover, getVideoCoverTransform } from "../camera/videoCover";

export type BackgroundMode = "live" | "freeze" | "image";

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  containerRef: RefObject<HTMLElement | null>;
  plate: HTMLCanvasElement | null;
  mode: BackgroundMode;
  replacement: HTMLImageElement | null;
}

function drawMirroredCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  w: number,
  h: number,
): void {
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  drawVideoCover(ctx, video, w, h);
  ctx.restore();
}

function drawImageCover(ctx: CanvasRenderingContext2D, image: CanvasImageSource, iw: number, ih: number, w: number, h: number): void {
  if (!iw || !ih) return;
  const { srcX, srcY, srcW, srcH } = getVideoCoverTransform(iw, ih, w, h);
  ctx.drawImage(image, srcX, srcY, srcW, srcH, 0, 0, w, h);
}

export function captureBackgroundPlate(
  video: HTMLVideoElement,
  cssW: number,
  cssH: number,
): HTMLCanvasElement | null {
  if (video.readyState < 2 || cssW < 2 || cssH < 2) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cssW);
  canvas.height = Math.round(cssH);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.save();
  ctx.translate(cssW, 0);
  ctx.scale(-1, 1);
  drawVideoCover(ctx, video, cssW, cssH);
  ctx.restore();
  return canvas;
}

export function BackgroundComposite({ videoRef, containerRef, plate, mode, replacement }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !plate || mode === "live") return;

    let raf = 0;
    const live = document.createElement("canvas");
    const cutout = document.createElement("canvas");
    const prevMask = document.createElement("canvas");
    const plateFit = document.createElement("canvas");
    const liveCtx = live.getContext("2d", { willReadFrequently: true });
    const cutCtx = cutout.getContext("2d", { willReadFrequently: true });
    const prevCtx = prevMask.getContext("2d", { willReadFrequently: true });
    const plateFitCtx = plateFit.getContext("2d", { willReadFrequently: true });
    const outCtx = canvas.getContext("2d");
    if (!liveCtx || !cutCtx || !prevCtx || !plateFitCtx || !outCtx) return;

    const resize = () => {
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      const w = Math.max(1, Math.round(cssW));
      const h = Math.max(1, Math.round(cssH));
      for (const c of [canvas, live, cutout, prevMask, plateFit]) {
        c.width = w;
        c.height = h;
      }
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      plateFitCtx.drawImage(plate, 0, 0, w, h);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let hasPrev = false;
    const render = () => {
      raf = requestAnimationFrame(render);
      const video = videoRef.current;
      const w = canvas.width;
      const h = canvas.height;
      if (!video || video.readyState < 2 || w === 0) return;

      liveCtx.setTransform(1, 0, 0, 1, 0, 0);
      liveCtx.clearRect(0, 0, w, h);
      drawMirroredCover(liveCtx, video, w, h);

      outCtx.setTransform(1, 0, 0, 1, 0, 0);
      outCtx.clearRect(0, 0, w, h);
      if (mode === "image" && replacement && replacement.naturalWidth) {
        drawImageCover(outCtx, replacement, replacement.naturalWidth, replacement.naturalHeight, w, h);
      } else {
        outCtx.drawImage(plate, 0, 0, w, h);
      }

      const liveData = liveCtx.getImageData(0, 0, w, h);
      const plateData = plateFitCtx.getImageData(0, 0, w, h);
      subtractAndDraw(liveData, plateData, cutCtx, prevCtx, outCtx, w, h, hasPrev);
      hasPrev = true;
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [videoRef, containerRef, plate, mode, replacement]);

  if (!plate || mode === "live") return null;
  return <canvas ref={canvasRef} className="bg-composite" aria-hidden />;
}

function subtractAndDraw(
  liveData: ImageData,
  plateData: ImageData,
  cutCtx: CanvasRenderingContext2D,
  prevCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  hasPrev: boolean,
): void {
  const next = cutCtx.createImageData(w, h);
  subtractPlate(liveData, plateData, next);
  const mixed = cutCtx.createImageData(w, h);
  mixMask(hasPrev ? prevCtx.getImageData(0, 0, w, h) : null, next, mixed);
  cutCtx.putImageData(mixed, 0, 0);
  prevCtx.putImageData(mixed, 0, 0);
  outCtx.drawImage(cutCtx.canvas, 0, 0);
}
