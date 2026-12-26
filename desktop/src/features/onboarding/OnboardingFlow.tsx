import { useRef, useState, type CSSProperties } from "react";
import { Camera, Check } from "lucide-react";
import { BlurFade } from "@/components/magicui/blur-fade";
import { ShimmerButton } from "@/components/magicui/shimmer-button";
import { OptionCards } from "@/components/OptionCards";
import { PrivacyBadge } from "@/components/PrivacyBadge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AppSettings } from "../../core/settings";
import { listPresets, type ProductPresetId } from "../../core/presets";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useCameraStream } from "../../camera/useCameraStream";
import { Phone3DOverlay } from "../../components/Phone3DOverlay";
import { RealVideoFingerOverlay } from "../../components/RealVideoFingerOverlay";
import { saveHandsUpCapture } from "../../recording/qualityArchive";
import type { HandProfile } from "../../tracking/handProfile";
import { useHandTracking } from "../../tracking/useHandTracking";
import { isRemoteVisionUrl } from "../../tracking/visionEndpoint";
import {
  SelfieActions,
  SelfieOverlay,
  useSelfieCapture,
  type SelfieDraft,
} from "./SelfieCapture";

interface Props {
  settings: AppSettings;
  onComplete: (patch: Partial<AppSettings>) => void;
}

type Step = "welcome" | "camera" | "selfie" | "calibrate" | "done";

const STEPS: { id: Step; label: string }[] = [
  { id: "welcome", label: "Preset" },
  { id: "camera", label: "Camera" },
  { id: "selfie", label: "Hand selfie" },
  { id: "calibrate", label: "Grip" },
];

const STEP_COPY: Record<Exclude<Step, "done">, { title: string; body: string }> = {
  welcome: {
    title: "Choose a preset",
    body: "Setup takes under 60 seconds. You can change the preset later in the studio.",
  },
  camera: {
    title: "Camera access",
    body: "Next: raise both hands with fingers spread for a 5-second selfie. We’ll size a real 6.1″ phone to your palms.",
  },
  selfie: {
    title: "Hand selfie",
    body: "Raise both hands, fingers spread, and hold still. Photo in 5 seconds.",
  },
  calibrate: {
    title: "Hold the phone",
    body: "Grip the edges: thumb on one side, pinky on the other, wrapping over the bezel like a real 6.1″ phone.",
  },
};

const CTA_CLASS = "h-10 self-start pointer-coarse:h-11 max-sm:self-stretch px-6 py-0 text-sm font-semibold text-primary-foreground";

export function OnboardingFlow({ settings, onComplete }: Props) {
  const [step, setStep] = useState<Step>("welcome");
  const [presetId, setPresetId] = useState<ProductPresetId>(settings.presetId);
  const [handProfile, setHandProfile] = useState<HandProfile | null>(settings.handProfile);
  const [selfieDraft, setSelfieDraft] = useState<SelfieDraft | null>(null);
  const cameraActive = step === "camera" || step === "selfie" || step === "calibrate";
  const trackHand = step === "selfie" || step === "calibrate";
  const { videoRef, videoRefCallback, error, ready, aspect, retry } = useCameraStream({
    enabled: cameraActive,
  });

  const previewRef = useRef<HTMLDivElement>(null);

  const tracking = useHandTracking({
    enabled: trackHand && ready,
    videoRef,
    maxFps: 30,
    smoothingStrength: 0.6,
    numHands: 2,
    handProfile,
    minConfidence: 0.35,
  });

  const selfie = useSelfieCapture({
    enabled: step === "selfie",
    videoRef,
    previewRef,
    ready,
    tracking,
    draft: selfieDraft,
    onDraft: (draft) => {
      setSelfieDraft(draft);
      void saveHandsUpCapture({
        photoDataUrl: draft.photo,
        profile: draft.profile,
        hands: draft.hands,
      }).catch(() => {
        /* the archive is a local quality aid; onboarding continues without it */
      });
    },
  });

  const presets = listPresets();
  const remoteVision = isRemoteVisionUrl(settings.visionEndpoint);

  const finish = (profile: HandProfile | null) => {
    onComplete({
      presetId,
      handCalibrationDone: true,
      onboardingComplete: true,
      handProfile: profile,
    });
    setStep("done");
  };

  const copy = step === "done" ? null : STEP_COPY[step];
  const stepIndex = STEPS.findIndex((item) => item.id === step);

  return (
    <div className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-5 px-6 py-8 max-sm:px-4 max-sm:py-5 short:gap-4 short:py-4">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Welcome to Conjure</h1>
          <PrivacyBadge remote={remoteVision} />
        </div>
        <p className="text-sm text-muted-foreground">
          {remoteVision
            ? "A remote Vision crop URL is set, so frames are sent to that host during the grip step."
            : "Camera and hand data stay on your device. We never upload your video."}
        </p>
        <ol className="flex gap-2" aria-label="Setup steps">
          {STEPS.map((item, i) => {
            const done = step === "done" || i < stepIndex;
            return (
              <li
                key={item.id}
                aria-current={i === stepIndex ? "step" : undefined}
                className={cn(
                  "flex flex-1 items-center gap-1.5 border-t-2 pt-2 text-xs transition-colors",
                  done || i === stepIndex
                    ? "border-primary text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5 text-primary" aria-label="Done" /> : null}
                {item.label}
              </li>
            );
          })}
        </ol>
      </header>

      {copy ? (
        // Only text is animated: a filter or transform on the live preview would cost frames.
        <BlurFade key={step} className="space-y-1">
          <h2 className="text-lg font-semibold">{copy.title}</h2>
          <p className="text-sm text-muted-foreground">{copy.body}</p>
        </BlurFade>
      ) : null}

      {step === "welcome" && (
        <>
          <OptionCards
            name="preset"
            legend="Preset"
            value={presetId}
            options={presets}
            onChange={setPresetId}
            className="grid-cols-3 max-[700px]:grid-cols-1"
            shine
          />
          <ShimmerButton
            type="button"
            className={CTA_CLASS}
            background="#6ea0ff"
            borderRadius="6px"
            onClick={() => setStep("camera")}
          >
            Continue
          </ShimmerButton>
        </>
      )}

      {cameraActive && (
        <section className="flex flex-col gap-4">
          {error ? <ErrorBanner error={error} onRetry={retry} /> : null}

          <div
            className="preview-wrap selfie-preview onboarding-preview"
            style={{ "--ar": aspect } as CSSProperties}
            ref={previewRef}
          >
            <video ref={videoRefCallback} playsInline muted autoPlay className="camera-preview" />
            {step === "selfie" && selfieDraft ? (
              <img src={selfieDraft.photo} alt="Hand selfie" className="selfie-photo" />
            ) : null}
            {step === "calibrate" && (
              <>
                <Phone3DOverlay tracking={tracking} showWatermark={false} videoRef={videoRef} />
                <RealVideoFingerOverlay
                  tracking={tracking}
                  videoRef={videoRef}
                  containerRef={previewRef}
                  visionEndpoint={settings.visionEndpoint}
                />
                {ready && !tracking?.phoneAnchor && (
                  <div className="preview-note">Show your full palm in the frame</div>
                )}
              </>
            )}
            {step === "selfie" && !selfieDraft && (
              <SelfieOverlay
                flash={selfie.flash}
                secondsLeft={selfie.secondsLeft}
                poseOk={selfie.poseOk}
                reason={selfie.reason}
                ready={ready}
              />
            )}
          </div>

          {step === "camera" && (
            <Button
              size="lg"
              className="self-start"
              disabled={!ready}
              onClick={() => setStep("selfie")}
            >
              <Camera />
              Take hand selfie
            </Button>
          )}
          {step === "selfie" && (
            <SelfieActions
              draft={selfieDraft}
              onUse={(profile) => {
                setHandProfile(profile);
                setStep("calibrate");
              }}
              onSkip={() => {
                setHandProfile(null);
                setStep("calibrate");
              }}
              onRetake={() => setSelfieDraft(null)}
            />
          )}
          {step === "calibrate" && (
            <ShimmerButton
              type="button"
              className={CTA_CLASS}
              background="#6ea0ff"
              borderRadius="6px"
              disabled={!tracking?.phoneAnchor}
              onClick={() => finish(handProfile)}
            >
              Looks good — open studio
            </ShimmerButton>
          )}
        </section>
      )}

      {step === "done" && (
        <p className="text-sm text-muted-foreground">You’re ready. Loading studio…</p>
      )}
    </div>
  );
}
