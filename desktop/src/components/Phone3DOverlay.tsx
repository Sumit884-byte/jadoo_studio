import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { PhoneOverlayMode } from "../core/settings";
import { toMirroredPreviewAnchor } from "../tracking/phoneAnchor";
import type { HandTrackingResult } from "../tracking/types";
import {
  createScene,
  disposeScene,
  fitCamera,
  paintScreen,
  posePhone,
  renderPhone,
  type PhoneScene,
} from "./phoneScene";

interface Props {
  tracking: HandTrackingResult | null;
  showWatermark: boolean;
  overlayMode?: PhoneOverlayMode;
  /** The video under the phone. Its frames light the phone and set its grain, on-device. */
  videoRef?: RefObject<HTMLVideoElement | null>;
}

export function Phone3DOverlay({ tracking, showWatermark, overlayMode = "virtual", videoRef }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PhoneScene | null>(null);
  const aspectRef = useRef(1);
  const watermarkRef = useRef(showWatermark);
  watermarkRef.current = showWatermark;
  const overlayModeRef = useRef(overlayMode);
  overlayModeRef.current = overlayMode;
  const anchorRef = useRef(tracking?.phoneAnchor ?? null);
  anchorRef.current = tracking?.phoneAnchor ?? null;
  const activeVideoRef = useRef(videoRef);
  activeVideoRef.current = videoRef;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const bundle = createScene();
    if (!bundle) return;
    sceneRef.current = bundle;
    host.appendChild(bundle.renderer.domElement);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      aspectRef.current = fitCamera(bundle, w, h);
      renderPhone(bundle, activeVideoRef.current?.current ?? null, anchorRef.current);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    return () => {
      ro.disconnect();
      bundle.renderer.domElement.remove();
      disposeScene(bundle);
      sceneRef.current = null;
    };
  }, []);

  // The playhead moves before a seek has decoded, so the light is only right once it lands.
  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return;
    const redraw = () => {
      if (sceneRef.current) renderPhone(sceneRef.current, video, anchorRef.current);
    };
    video.addEventListener("seeked", redraw);
    return () => video.removeEventListener("seeked", redraw);
  }, [videoRef]);

  useEffect(() => {
    const bundle = sceneRef.current;
    const raw = tracking?.phoneAnchor;
    if (!bundle) return;
    if (!raw) {
      bundle.phone.visible = false;
      renderPhone(bundle, null, null);
      return;
    }

    const anchor = toMirroredPreviewAnchor(raw);
    posePhone(bundle, anchor, aspectRef.current || 1, overlayModeRef.current);

    paintScreen(bundle.screenCtx, watermarkRef.current);
    bundle.screenTexture.needsUpdate = true;
    renderPhone(bundle, videoRef?.current ?? null, raw);
  }, [tracking, showWatermark, overlayMode, videoRef]);

  return (
    <div
      ref={hostRef}
      className="phone-3d-host"
      data-has-phone={tracking?.phoneAnchor ? "1" : "0"}
      aria-hidden
    />
  );
}
