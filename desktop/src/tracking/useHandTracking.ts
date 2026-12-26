import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { createHandTracker } from "./createHandTracker";
import type { HandTrackerOptions, HandTrackingResult } from "./types";
import type { HandTracker } from "./types";

interface Options extends HandTrackerOptions {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  minConfidence?: number;
}

export function useHandTracking({
  enabled,
  videoRef,
  minConfidence = 0.35,
  handProfile = null,
  overlayMode = "virtual",
  maxFps,
  ...trackerOptions
}: Options): HandTrackingResult | null {
  const [tracking, setTracking] = useState<HandTrackingResult | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const profileRef = useRef(handProfile);
  profileRef.current = handProfile;
  const overlayRef = useRef(overlayMode);
  overlayRef.current = overlayMode;
  const maxFpsRef = useRef(maxFps);
  maxFpsRef.current = maxFps;
  const optionsKey = JSON.stringify({ ...trackerOptions, numHands: trackerOptions.numHands ?? 2 });

  useEffect(() => {
    if (!enabled) {
      setTracking(null);
      return;
    }

    let cancelled = false;
    let raf = 0;

    (async () => {
      const opts = JSON.parse(optionsKey) as Omit<HandTrackerOptions, "maxFps">;
      const tracker = await createHandTracker({
        ...opts,
        maxFps: maxFpsRef.current,
        handProfile: profileRef.current,
        overlayMode: overlayRef.current,
      });
      if (cancelled) {
        await tracker.dispose();
        return;
      }
      tracker.setHandProfile(profileRef.current ?? null);
      tracker.setOverlayMode(overlayRef.current);
      trackerRef.current = tracker;

      let lastAt = -Infinity;
      const tick = () => {
        const video = videoRef.current;
        const now = performance.now();
        // 2ms of slack so a 30fps cap on a 60Hz display lands on every second frame.
        const minGapMs = 1000 / Math.max(1, maxFpsRef.current) - 2;
        if (video && trackerRef.current && now - lastAt >= minGapMs) {
          lastAt = now;
          void trackerRef.current
            .processFrame(video, now)
            .then((r) => {
              if (cancelled) return;
              const lost = r.confidence < minConfidence && !r.phoneAnchor;
              setTracking(lost ? { ...r, phoneAnchor: null } : r);
            })
            .catch(() => {
              /* tracker was disposed mid-frame */
            });
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      void trackerRef.current?.dispose();
      trackerRef.current = null;
    };
  }, [enabled, videoRef, minConfidence, optionsKey]);

  useEffect(() => {
    trackerRef.current?.setHandProfile(handProfile ?? null);
  }, [handProfile]);

  useEffect(() => {
    trackerRef.current?.setOverlayMode(overlayMode);
  }, [overlayMode]);

  return tracking;
}
