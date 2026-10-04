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
  ...trackerOptions
}: Options): HandTrackingResult | null {
  const [tracking, setTracking] = useState<HandTrackingResult | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const profileRef = useRef(handProfile);
  profileRef.current = handProfile;
  const overlayRef = useRef(overlayMode);
  overlayRef.current = overlayMode;
  const optionsKey = JSON.stringify({ ...trackerOptions, numHands: trackerOptions.numHands ?? 2 });

  useEffect(() => {
    if (!enabled) {
      setTracking(null);
      return;
    }

    let cancelled = false;
    let raf = 0;

    (async () => {
      const opts = JSON.parse(optionsKey) as HandTrackerOptions;
      const tracker = await createHandTracker({
        ...opts,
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

      const tick = () => {
        const video = videoRef.current;
        if (video && trackerRef.current) {
          void trackerRef.current
            .processFrame(video, performance.now())
            .then((r) => {
              if (cancelled) return;
              const lost = r.confidence < minConfidence && !r.phoneAnchor;
              setTracking(lost ? { ...r, phoneAnchor: null } : r);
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
