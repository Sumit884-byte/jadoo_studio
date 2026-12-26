import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { drawMirroredCoverImage, drawVideoCover, getVideoCoverTransform, landmarkToPreviewPixels } from "../camera/videoCover";
import { ColorModel, contactShadow, fingerMatte, sampleMask, type FingerShape } from "../tracking/edgeMatte";
import { FRONT_FINGERS, fingerSizeRef, palmWidthPx, shouldDrawFrontFinger } from "../tracking/frontFingers";
import { handBox } from "../tracking/handBox";
import { HybridSkinSegmenter } from "../tracking/hybridSkinSegmenter";
import { paintConfidenceAlpha } from "../tracking/skinMask";
import type { SkinMask } from "../tracking/skinMask";
import { phoneDisplayRect, segmentNearPhone } from "../tracking/phoneBounds";
import type { DisplayPhoneRect } from "../tracking/phoneBounds";
import type { HandLandmark, HandTrackingResult } from "../tracking/types";

const BEHIND_CHAINS = [
  [5, 6],
  [9, 10],
  [13, 14],
];

interface Props {
  tracking: HandTrackingResult | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  containerRef: RefObject<HTMLElement | null>;
  visionEndpoint?: string;
}

function mirrorX(x: number): number {
  return 1 - x;
}

function phoneDepthRef(landmarks: HandLandmark[]): number {
  return (landmarks[0].z + landmarks[5].z + landmarks[9].z + landmarks[17].z) / 4;
}

function isBehindSegment(a: HandLandmark, b: HandLandmark, depthRef: number): boolean {
  return (a.z + b.z) / 2 >= depthRef - 0.004;
}

function fillTaperedFinger(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  radii: number[],
): void {
  if (points.length < 2) return;

  const left: { x: number; y: number }[] = [];
  const right: { x: number; y: number }[] = [];
  for (let i = 0; i < points.length; i += 1) {
    let tx: number;
    let ty: number;
    if (i === 0) {
      tx = points[1].x - points[0].x;
      ty = points[1].y - points[0].y;
    } else if (i === points.length - 1) {
      tx = points[i].x - points[i - 1].x;
      ty = points[i].y - points[i - 1].y;
    } else {
      tx = points[i + 1].x - points[i - 1].x;
      ty = points[i + 1].y - points[i - 1].y;
    }
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    left.push({ x: points[i].x + nx * radii[i], y: points[i].y + ny * radii[i] });
    right.push({ x: points[i].x - nx * radii[i], y: points[i].y - ny * radii[i] });
  }

  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i += 1) ctx.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i -= 1) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < points.length; i += 1) {
    ctx.beginPath();
    ctx.arc(points[i].x, points[i].y, radii[i], 0, Math.PI * 2);
    ctx.fill();
  }
}

function fillPhoneClip(
  ctx: CanvasRenderingContext2D,
  rect: DisplayPhoneRect,
  cssW: number,
  cssH: number,
  dpr: number,
): void {
  const cx = rect.cx * cssW * dpr;
  const cy = rect.cy * cssH * dpr;
  const hw = rect.halfW * cssW * dpr;
  const hh = rect.halfH * cssW * dpr;
  const pad = 1.5 * dpr;
  const rw = (hw + pad) * 2;
  const rh = (hh + pad) * 2;
  const radius = rw * 0.124;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rect.rotationRad);
  ctx.beginPath();
  ctx.roundRect(-rw / 2, -rh / 2, rw, rh, radius);
  ctx.fill();
  ctx.restore();
}

function drawMirroredVideo(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  cssW: number,
  cssH: number,
  dpr: number,
): void {
  ctx.save();
  ctx.translate(cssW * dpr, 0);
  ctx.scale(-dpr, dpr);
  drawVideoCover(ctx, video, cssW, cssH);
  ctx.restore();
}

function toPx(
  lm: HandLandmark,
  video: HTMLVideoElement,
  cssW: number,
  cssH: number,
  dpr: number,
): { x: number; y: number } {
  const p = landmarkToPreviewPixels(lm, video.videoWidth, video.videoHeight, cssW, cssH, true);
  return { x: p.x * dpr, y: p.y * dpr };
}

/** Edge work runs on a small copy of the box around the phone, so it fits in a display frame. */
const MATTE_EDGE = 340;
/** The box reaches past the phone, because the phone's soft shadow must not fall on a finger in front of it. */
const BOX_WIDTH = 1.5;
const BOX_HEIGHT = 1.08;

export function RealVideoFingerOverlay({
  tracking,
  videoRef,
  containerRef,
  visionEndpoint = "",
}: Props) {
  const frontRef = useRef<HTMLCanvasElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const trackingRef = useRef(tracking);
  trackingRef.current = tracking;

  useEffect(() => {
    const container = containerRef.current;
    const front = frontRef.current;
    const back = backRef.current;
    if (!container || !front || !back) return;

    let raf = 0;
    const fingerMask = document.createElement("canvas");
    const phoneMask = document.createElement("canvas");
    const backMask = document.createElement("canvas");
    const videoFrame = document.createElement("canvas");
    const small = document.createElement("canvas");
    const skinVideo = document.createElement("canvas");
    const skinPreview = document.createElement("canvas");
    const fingerCtx = fingerMask.getContext("2d");
    const phoneCtx = phoneMask.getContext("2d");
    const backMaskCtx = backMask.getContext("2d");
    const videoCtx = videoFrame.getContext("2d");
    const smallCtx = small.getContext("2d", { willReadFrequently: true });
    const skinVideoCtx = skinVideo.getContext("2d");
    const skinPreviewCtx = skinPreview.getContext("2d");
    const frontCtx = front.getContext("2d");
    const backCtx = back.getContext("2d");
    if (
      !fingerCtx ||
      !phoneCtx ||
      !backMaskCtx ||
      !videoCtx ||
      !smallCtx ||
      !skinVideoCtx ||
      !skinPreviewCtx ||
      !frontCtx ||
      !backCtx
    ) {
      return;
    }

    const segmenter = new HybridSkinSegmenter(visionEndpoint);
    void segmenter.init();
    const colors = new ColorModel();
    let paintedSkin: SkinMask | null = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      for (const canvas of [front, back, fingerMask, phoneMask, backMask, videoFrame, skinPreview]) {
        canvas.width = w;
        canvas.height = h;
      }
      front.style.width = `${cssW}px`;
      front.style.height = `${cssH}px`;
      back.style.width = `${cssW}px`;
      back.style.height = `${cssH}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const render = () => {
      raf = requestAnimationFrame(render);
      const video = videoRef.current;
      const frame = trackingRef.current;
      const landmarks = frame?.landmarks;
      const anchor = frame?.phoneAnchor;
      const w = front.width;
      const h = front.height;
      if (!video || video.readyState < 2 || !landmarks?.length || !anchor || w === 0 || h === 0) {
        frontCtx.clearRect(0, 0, w, h);
        backCtx.clearRect(0, 0, w, h);
        return;
      }

      const dpr = w / Math.max(1, container.clientWidth);
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      const phoneRect = phoneDisplayRect(anchor);
      const depthRef = phoneDepthRef(landmarks);
      const indexPx = toPx(landmarks[5], video, cssW, cssH, dpr);
      const pinkyPx = toPx(landmarks[17], video, cssW, cssH, dpr);
      const palmPx = fingerSizeRef(palmWidthPx(indexPx, pinkyPx), anchor.scale * cssW * dpr);

      const skin = segmenter.request(
        video,
        performance.now(),
        handBox(landmarks, anchor, video.videoWidth / video.videoHeight),
      );
      const skinReady = Boolean(skin && video.videoWidth > 1);
      if (skinReady && skin && (skin !== paintedSkin || skinVideo.width !== video.videoWidth)) {
        if (skinVideo.width !== video.videoWidth || skinVideo.height !== video.videoHeight) {
          skinVideo.width = video.videoWidth;
          skinVideo.height = video.videoHeight;
        }
        const skinData = skinVideoCtx.createImageData(skinVideo.width, skinVideo.height);
        paintConfidenceAlpha(skinData, skin);
        skinVideoCtx.putImageData(skinData, 0, 0);
        skinPreviewCtx.clearRect(0, 0, w, h);
        drawMirroredCoverImage(
          skinPreviewCtx,
          skinVideo,
          video.videoWidth,
          video.videoHeight,
          cssW,
          cssH,
          dpr,
        );
        paintedSkin = skin;
      }

      const fingers: FingerShape[] = FRONT_FINGERS.filter((spec) =>
        shouldDrawFrontFinger(landmarks, spec, phoneRect, depthRef, video.videoWidth / video.videoHeight),
      ).map((spec) => ({
        points: spec.joints.map((idx) => toPx(landmarks[idx], video, cssW, cssH, dpr)),
        radii: spec.radii.map((r) => Math.max(1.6 * dpr, r * palmPx)),
        weight: 1,
      }));
      frontCtx.clearRect(0, 0, w, h);
      if (fingers.length > 0) {
        const hw = phoneRect.halfW * w * BOX_WIDTH;
        const hh = phoneRect.halfH * w * BOX_HEIGHT;
        const c = Math.abs(Math.cos(phoneRect.rotationRad));
        const s = Math.abs(Math.sin(phoneRect.rotationRad));
        const ex = hw * c + hh * s;
        const ey = hw * s + hh * c;
        const x0 = Math.max(0, Math.floor(phoneRect.cx * w - ex));
        const y0 = Math.max(0, Math.floor(phoneRect.cy * h - ey));
        const bw = Math.min(w, Math.ceil(phoneRect.cx * w + ex)) - x0;
        const bh = Math.min(h, Math.ceil(phoneRect.cy * h + ey)) - y0;
        const k = Math.min(1, MATTE_EDGE / Math.max(bw, bh, 1));
        const sw = Math.round(bw * k);
        const sh = Math.round(bh * k);
        if (sw > 4 && sh > 4) {
          videoCtx.clearRect(0, 0, w, h);
          drawMirroredVideo(videoCtx, video, cssW, cssH, dpr);
          if (small.width !== sw || small.height !== sh) {
            small.width = sw;
            small.height = sh;
          }
          smallCtx.drawImage(videoFrame, x0, y0, bw, bh, 0, 0, sw, sh);
          const image = smallCtx.getImageData(0, 0, sw, sh);
          const cover = getVideoCoverTransform(video.videoWidth, video.videoHeight, cssW, cssH);
          const matte = fingerMatte({
            colors,
            image,
            fingers: fingers.map((f) => ({
              ...f,
              points: f.points.map((p) => ({ x: (p.x - x0) * k, y: (p.y - y0) * k })),
              radii: f.radii.map((r) => r * k),
            })),
            personAt: skin
              ? (x, y) =>
                  sampleMask(
                    skin,
                    (cover.srcX + (cssW - (x / k + x0) / dpr) / cover.scale) / video.videoWidth,
                    (cover.srcY + (y / k + y0) / dpr / cover.scale) / video.videoHeight,
                  )
              : null,
          });
          const shade = contactShadow(matte, sw, sh, phoneRect.halfW * w * k * 0.09);

          phoneCtx.clearRect(0, 0, w, h);
          phoneCtx.fillStyle = "#fff";
          fillPhoneClip(phoneCtx, phoneRect, cssW, cssH, dpr);

          // Finger shadow on the glass, then the finger itself.
          const paint = (alpha: Float32Array, strength: number) => {
            for (let i = 0; i < alpha.length; i += 1) {
              image.data[i * 4] = 0;
              image.data[i * 4 + 1] = 0;
              image.data[i * 4 + 2] = 0;
              image.data[i * 4 + 3] = alpha[i] * strength * 255;
            }
            smallCtx.putImageData(image, 0, 0);
          };
          frontCtx.imageSmoothingQuality = "high";
          paint(shade, 0.32);
          frontCtx.drawImage(small, x0, y0, bw, bh);
          frontCtx.globalCompositeOperation = "destination-in";
          frontCtx.drawImage(phoneMask, 0, 0);
          frontCtx.globalCompositeOperation = "source-over";
          paint(matte, 1);
          fingerCtx.clearRect(0, 0, w, h);
          fingerCtx.drawImage(videoFrame, 0, 0);
          fingerCtx.globalCompositeOperation = "destination-in";
          fingerCtx.drawImage(small, x0, y0, bw, bh);
          fingerCtx.globalCompositeOperation = "source-over";
          frontCtx.drawImage(fingerMask, 0, 0);
        }
      }

      backMaskCtx.clearRect(0, 0, w, h);
      backMaskCtx.fillStyle = "#fff";
      let anyBack = false;
      for (const chain of BEHIND_CHAINS) {
        let draw = false;
        for (let i = 0; i < chain.length - 1; i += 1) {
          const a = landmarks[chain[i]];
          const b = landmarks[chain[i + 1]];
          if (segmentNearPhone(a, b, phoneRect, mirrorX) && isBehindSegment(a, b, depthRef)) {
            draw = true;
            break;
          }
        }
        if (!draw) continue;
        const points = chain.map((idx) => toPx(landmarks[idx], video, cssW, cssH, dpr));
        const radii = chain.map((_, i) => {
          const t = i / Math.max(1, chain.length - 1);
          return Math.max(2 * dpr, palmPx * (0.1 - t * 0.022));
        });
        fillTaperedFinger(backMaskCtx, points, radii);
        anyBack = true;
      }

      if (anyBack) {
        if (skinReady) {
          backMaskCtx.globalCompositeOperation = "destination-in";
          backMaskCtx.drawImage(skinPreview, 0, 0);
          backMaskCtx.globalCompositeOperation = "source-over";
        }
        backCtx.clearRect(0, 0, w, h);
        drawMirroredVideo(backCtx, video, cssW, cssH, dpr);
        backCtx.globalCompositeOperation = "destination-in";
        backCtx.drawImage(backMask, 0, 0);
        backCtx.globalCompositeOperation = "source-over";
      } else {
        backCtx.clearRect(0, 0, w, h);
      }
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      void segmenter.dispose();
    };
  }, [videoRef, containerRef, visionEndpoint]);

  return (
    <>
      <canvas ref={backRef} className="real-finger-canvas real-finger-behind" aria-hidden />
      <canvas ref={frontRef} className="real-finger-canvas real-finger-front" aria-hidden />
    </>
  );
}
