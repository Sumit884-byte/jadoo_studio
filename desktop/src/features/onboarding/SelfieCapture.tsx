import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { BorderBeam } from "@/components/magicui/border-beam";
import { cn } from "@/lib/utils";
import { captureMirroredStill } from "../../camera/captureStill";
import { buildHandProfile, selfiePoseStatus, type HandProfile } from "../../tracking/handProfile";
import type { HandLandmark, HandTrackingResult } from "../../tracking/types";

const COUNTDOWN_SEC = 5;

export interface SelfieDraft {
  profile: HandProfile;
  photo: string;
  hands: HandLandmark[][];
}

interface CaptureOptions {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  previewRef: RefObject<HTMLDivElement | null>;
  ready: boolean;
  tracking: HandTrackingResult | null;
  draft: SelfieDraft | null;
  onDraft: (draft: SelfieDraft) => void;
}

export function useSelfieCapture({
  enabled,
  videoRef,
  previewRef,
  ready,
  tracking,
  draft,
  onDraft,
}: CaptureOptions) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SEC);
  const [flash, setFlash] = useState(false);
  const capturingRef = useRef(false);
  const trackingRef = useRef(tracking);
  const onDraftRef = useRef(onDraft);
  trackingRef.current = tracking;
  onDraftRef.current = onDraft;

  const pose = selfiePoseStatus(tracking?.hands ?? []);
  const poseOk = enabled && pose.ok && ready && !draft;

  useEffect(() => {
    if (!enabled || draft || capturingRef.current) return;
    if (!poseOk) {
      setSecondsLeft(COUNTDOWN_SEC);
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        window.clearInterval(id);
        if (capturingRef.current) return 0;
        capturingRef.current = true;
        const video = videoRef.current;
        const box = previewRef.current;
        const next = buildHandProfile(trackingRef.current?.hands ?? []);
        if (!video || !box || !next) {
          capturingRef.current = false;
          return COUNTDOWN_SEC;
        }
        const still = captureMirroredStill(video, box.clientWidth, box.clientHeight);
        if (!still) {
          capturingRef.current = false;
          return COUNTDOWN_SEC;
        }
        setFlash(true);
        window.setTimeout(() => setFlash(false), 140);
        onDraftRef.current({
          profile: next,
          photo: still,
          hands: trackingRef.current?.hands ?? [],
        });
        capturingRef.current = false;
        return 0;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [draft, enabled, poseOk, previewRef, videoRef]);

  return {
    secondsLeft,
    flash,
    poseOk,
    reason: pose.ok ? "Hold still" : pose.reason,
  };
}

export function SelfieOverlay({
  flash,
  secondsLeft,
  poseOk,
  reason,
  ready,
}: {
  flash: boolean;
  secondsLeft: number;
  poseOk: boolean;
  reason: string;
  ready: boolean;
}) {
  return (
    <>
      {flash ? <div className="selfie-flash" /> : null}
      {poseOk ? (
        <>
          <div className="selfie-countdown">{secondsLeft}</div>
          <BorderBeam size={160} duration={COUNTDOWN_SEC} borderWidth={2} colorFrom="#6ea0ff" colorTo="#4edea3" />
        </>
      ) : null}
      <div className={cn("preview-note", poseOk && "border-ok/60 text-ok")} aria-live="polite">
        {!ready ? "Starting camera…" : poseOk ? `Hold still — ${secondsLeft}` : reason}
      </div>
    </>
  );
}

export function SelfieActions({
  draft,
  onUse,
  onSkip,
  onRetake,
}: {
  draft: SelfieDraft | null;
  onUse: (profile: HandProfile) => void;
  onSkip: () => void;
  onRetake: () => void;
}) {
  if (draft) {
    return (
      <>
        <p className="text-xs text-muted-foreground">
          Measured palm width {draft.profile.palmWidthNorm.toFixed(3)} of frame · phone will sit at{" "}
          {Math.round(draft.profile.phoneWidthPerPalmWidth * 100)}% of your live palm.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => onUse(draft.profile)}>
            Use this selfie
          </Button>
          <Button size="lg" variant="secondary" onClick={onRetake}>
            Retake
          </Button>
        </div>
      </>
    );
  }
  return (
    <Button size="lg" variant="secondary" className="self-start" onClick={onSkip}>
      Skip — use typical hand size
    </Button>
  );
}
