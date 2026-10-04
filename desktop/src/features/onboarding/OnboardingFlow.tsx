import { useRef, useState } from "react";
import type { AppSettings } from "../../core/settings";
import { listPresets, type ProductPresetId } from "../../core/presets";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useCameraStream } from "../../camera/useCameraStream";
import { Phone3DOverlay } from "../../components/Phone3DOverlay";
import { RealVideoFingerOverlay } from "../../components/RealVideoFingerOverlay";
import { saveHandsUpCapture } from "../../recording/qualityArchive";
import type { HandProfile } from "../../tracking/handProfile";
import { useHandTracking } from "../../tracking/useHandTracking";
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

export function OnboardingFlow({ settings, onComplete }: Props) {
  const [step, setStep] = useState<Step>("welcome");
  const [presetId, setPresetId] = useState<ProductPresetId>(settings.presetId);
  const [handProfile, setHandProfile] = useState<HandProfile | null>(settings.handProfile);
  const [selfieDraft, setSelfieDraft] = useState<SelfieDraft | null>(null);
  const cameraActive = step === "camera" || step === "selfie" || step === "calibrate";
  const trackHand = step === "selfie" || step === "calibrate";
  const { videoRef, videoRefCallback, error, ready, retry } = useCameraStream({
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
      });
    },
  });

  const presets = listPresets();

  const finish = (profile: HandProfile | null) => {
    onComplete({
      presetId,
      handCalibrationDone: true,
      onboardingComplete: true,
      handProfile: profile,
    });
    setStep("done");
  };

  return (
    <div className="onboarding">
      <header>
        <p className="eyebrow">First-run · under 60 seconds</p>
        <div className="brand-row">
          <h1>Welcome to Jadoo Studio</h1>
          <span className="status-pill">
            <span className="status-dot" aria-hidden />
            Offline · on-device
          </span>
        </div>
        <p className="muted">
          Camera and hand data stay on your device. We never upload your video.
        </p>
      </header>

      {step === "welcome" && (
        <section className="panel">
          <h2>Choose a preset</h2>
          <div className="preset-grid">
            {presets.map((p) => (
              <label key={p.id} className={`preset-card ${presetId === p.id ? "active" : ""}`}>
                <input
                  type="radio"
                  name="preset"
                  checked={presetId === p.id}
                  onChange={() => setPresetId(p.id)}
                />
                <span className="preset-title">{p.label}</span>
                <span className="muted">{p.description}</span>
              </label>
            ))}
          </div>
          <button type="button" onClick={() => setStep("camera")}>
            Continue
          </button>
        </section>
      )}

      {cameraActive && (
        <section className="panel">
          {step === "camera" && (
            <>
              <h2>Camera access</h2>
              <p className="muted">
                Next: raise both hands with fingers spread for a 5-second selfie. We’ll size a real
                6.1″ phone to your palms.
              </p>
            </>
          )}
          {step === "selfie" && (
            <>
              <h2>Hand selfie</h2>
              <p className="muted">
                Raise both hands, fingers spread, and hold still. Photo in 5 seconds.
              </p>
            </>
          )}
          {step === "calibrate" && (
            <>
              <h2>Hold the phone</h2>
              <p className="muted">
                Grip the edges: thumb on one side, pinky on the other, wrapping over the bezel like a
                real 6.1″ phone.
              </p>
            </>
          )}

          {error ? <ErrorBanner error={error} onRetry={retry} /> : null}

          <div className="preview-wrap selfie-preview" ref={previewRef}>
            <video ref={videoRefCallback} playsInline muted autoPlay className="camera-preview" />
            {step === "selfie" && selfieDraft ? (
              <img src={selfieDraft.photo} alt="Hand selfie" className="selfie-photo" />
            ) : null}
            {step === "calibrate" && (
              <>
                <Phone3DOverlay tracking={tracking} showWatermark={false} />
                <RealVideoFingerOverlay
                  tracking={tracking}
                  videoRef={videoRef}
                  containerRef={previewRef}
                  visionEndpoint={settings.visionEndpoint}
                />
                {ready && !tracking?.phoneAnchor && (
                  <div className="tracking-hint">Show your full palm in the frame</div>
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
            <button type="button" disabled={!ready} onClick={() => setStep("selfie")}>
              Take hand selfie
            </button>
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
            <button
              type="button"
              disabled={!tracking?.phoneAnchor}
              onClick={() => finish(handProfile)}
            >
              Looks good — open studio
            </button>
          )}
        </section>
      )}

      {step === "done" && (
        <section className="panel">
          <p>You’re ready. Loading studio…</p>
        </section>
      )}
    </div>
  );
}
