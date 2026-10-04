import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { AppSettings } from "../../core/settings";
import { parseOverlayMode, saveSettings } from "../../core/settings";
import { landmarksToPhoneAnchor } from "../../tracking/phoneAnchor";
import { isRemoteVisionUrl, parseVisionEndpoint } from "../../tracking/visionEndpoint";
import { getPreset, listPresets, type ProductPresetId } from "../../core/presets";
import {
  listPerformanceModes,
  PERFORMANCE_MODES,
  type PerformanceModeId,
} from "../../core/performance";
import { listExportPresets, type ExportPresetId } from "../../core/exportPresets";
import { useCameraStream } from "../../camera/useCameraStream";
import { ErrorBanner } from "../../components/ErrorBanner";
import {
  BackgroundComposite,
  captureBackgroundPlate,
  type BackgroundMode,
} from "../../components/BackgroundComposite";
import { Phone3DOverlay } from "../../components/Phone3DOverlay";
import { RealVideoFingerOverlay } from "../../components/RealVideoFingerOverlay";
import { userErrorFromUnknown, type UserFacingError } from "../../core/errors";
import { useHandTracking } from "../../tracking/useHandTracking";
import { StubLicenseService } from "../../stubs/licensing";
import { trackingAt } from "../../recording/motionPlayback";
import {
  loadQualityBlob,
  loadQualityCatalog,
  qualityFileUrl,
  saveTakeCapture,
} from "../../recording/qualityArchive";
import { emptyCatalog, type QualityCatalog, type QualityItem } from "../../recording/qualityTypes";
import { retrackTake } from "../../recording/retrackTake";
import { takeExtension } from "../../recording/recorderMime";
import {
  appendJournalEntry,
  createSessionId,
  listRecoverableSessions,
} from "../../recording/sessionJournal";
import { TakeRecorder } from "../../recording/TakeRecorder";
import {
  downloadBlob,
  formatDuration,
  revokeTake,
  type RecordedTake,
} from "../../recording/takeTypes";
import { EditHistory } from "../../core/editHistory";

interface Props {
  settings: AppSettings;
  onSettingsChange: (s: AppSettings) => void;
  onResetOnboarding: () => void;
}

type Stage = "live" | "analyzing" | "review" | "post";

export function StudioShell({ settings, onSettingsChange, onResetOnboarding }: Props) {
  const [presetId, setPresetId] = useState(settings.presetId);
  const [perfId, setPerfId] = useState(settings.performanceModeId);
  const [exportId, setExportId] = useState<ExportPresetId>("mp4_1080p");
  const previewRef = useRef<HTMLDivElement>(null);
  const takeVideoRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<TakeRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [stage, setStage] = useState<Stage>("live");
  const [take, setTake] = useState<RecordedTake | null>(null);
  const [analyzeRatio, setAnalyzeRatio] = useState(0);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [recError, setRecError] = useState<UserFacingError | null>(null);
  const [catalog, setCatalog] = useState<QualityCatalog>(emptyCatalog);
  const [archiveNote, setArchiveNote] = useState<string | null>(null);
  const [history] = useState(() => new EditHistory());
  const recoverable = listRecoverableSessions();

  const preset = getPreset(presetId);
  const perf = PERFORMANCE_MODES[perfId];
  const { videoRef, videoRefCallback, error, ready, retry, getStream } = useCameraStream();
  const license = useMemo(() => new StubLicenseService("free"), []);

  const [watermark, setWatermark] = useState(true);
  const [bgPlate, setBgPlate] = useState<HTMLCanvasElement | null>(null);
  const [bgMode, setBgMode] = useState<BackgroundMode>("live");
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const bgFileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void license.getCapabilities().then((c) => setWatermark(c.watermarkEnabled));
  }, [license]);

  const refreshCatalog = async () => {
    setCatalog(await loadQualityCatalog());
  };

  useEffect(() => {
    void refreshCatalog();
  }, []);

  const persistTake = async (next: RecordedTake) => {
    try {
      await saveTakeCapture(next);
      await refreshCatalog();
      setArchiveNote("Saved under benchmarks/captures for quality checks");
    } catch (err) {
      setArchiveNote(err instanceof Error ? err.message : "Could not save the take");
    }
  };

  const live = stage === "live";
  const trackerOptions = {
    maxFps: perf.trackingFpsCap,
    smoothingStrength: preset.smoothingStrength * perf.smoothingMultiplier,
    minConfidence: 0.35,
    numHands: 2 as const,
    handProfile: settings.handProfile,
    overlayMode: settings.overlayMode,
  };

  const liveTracking = useHandTracking({
    ...trackerOptions,
    enabled: live && ready,
    videoRef,
  });

  useEffect(() => {
    if (!recording || !liveTracking) return;
    recorderRef.current?.pushMotion(liveTracking);
  }, [recording, liveTracking]);

  useEffect(() => {
    if (!recording) return;
    const started = performance.now();
    setRecElapsedMs(0);
    const id = window.setInterval(() => setRecElapsedMs(performance.now() - started), 250);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (stage !== "post" && stage !== "review") return;
    const video = takeVideoRef.current;
    const sync = () => {
      const node = takeVideoRef.current;
      if (node) setPlayheadMs(node.currentTime * 1000);
    };
    let raf = 0;
    const tick = () => {
      sync();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    video?.addEventListener("timeupdate", sync);
    video?.addEventListener("seeked", sync);
    return () => {
      cancelAnimationFrame(raf);
      video?.removeEventListener("timeupdate", sync);
      video?.removeEventListener("seeked", sync);
    };
  }, [stage]);

  useEffect(() => {
    if (stage !== "analyzing" || !take) return;
    const video = takeVideoRef.current;
    if (!video) return;
    let cancelled = false;
    setAnalyzeRatio(0);
    (async () => {
      try {
        const motion = await retrackTake(
          video,
          {
            maxFps: trackerOptions.maxFps,
            smoothingStrength: trackerOptions.smoothingStrength,
            numHands: 2,
            handProfile: settings.handProfile,
            overlayMode: settings.overlayMode,
          },
          (ratio) => {
            if (!cancelled) setAnalyzeRatio(ratio);
          },
        );
        if (cancelled) return;
        if (motion.length > 0) {
          const updated = { ...take, motion, motionSource: "post" as const };
          setTake(updated);
          void persistTake(updated);
        }
      } catch {
        /* keep the live sidecar and still let the user add the phone */
      } finally {
        if (!cancelled) {
          video.pause();
          video.currentTime = 0;
          setStage("review");
        }
      }
    })();
    return () => {
      cancelled = true;
      video.pause();
    };
  }, [stage, take?.id, settings.handProfile, settings.overlayMode, trackerOptions.maxFps, trackerOptions.smoothingStrength]);

  const remappedMotion = useMemo(() => {
    if (!take) return [];
    return take.motion.map((sample) => {
      if (!sample.landmarks?.length) return sample;
      return {
        ...sample,
        phoneAnchor: landmarksToPhoneAnchor(sample.landmarks, settings.handProfile, {
          worldLandmarks: sample.worldLandmarks,
          handedness: sample.handedness,
          overlayMode: settings.overlayMode,
        }),
      };
    });
  }, [take, settings.handProfile, settings.overlayMode]);

  const postTracking =
    stage === "post" && take ? trackingAt(remappedMotion, playheadMs) : null;
  const previewTracking = live ? liveTracking : postTracking;
  const overlayVideoRef = live ? videoRef : takeVideoRef;
  const showPhone = live || stage === "post";

  const patchSettings = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    saveSettings(next);
    onSettingsChange(next);
  };

  const discardTake = () => {
    if (take) revokeTake(take);
    setTake(null);
    setPlayheadMs(0);
    setAnalyzeRatio(0);
    setStage("live");
  };

  const openSavedTake = async (item: QualityItem) => {
    if (!item.files.video) return;
    try {
      const videoBlob = await loadQualityBlob(item.files.video);
      let motion = take?.id === item.id ? take.motion : [];
      if (item.files.motion) {
        const raw = JSON.parse(await (await loadQualityBlob(item.files.motion)).text()) as {
          samples?: RecordedTake["motion"];
        };
        motion = raw.samples ?? [];
      }
      if (take) revokeTake(take);
      setTake({
        id: item.id,
        startedAt: item.createdAt,
        endedAt: item.createdAt,
        mimeType: item.mimeType ?? videoBlob.type ?? "video/webm",
        videoBlob,
        videoUrl: URL.createObjectURL(videoBlob),
        durationMs: item.durationMs ?? 0,
        motion,
        motionSource: item.motionSource ?? "post",
        handProfile: item.handProfile ?? settings.handProfile,
        presetId: item.presetId ?? presetId,
      });
      setStage("review");
    } catch (err) {
      setRecError(userErrorFromUnknown(err));
    }
  };

  const toggleRecord = async () => {
    setRecError(null);
    if (!recording) {
      const stream = getStream();
      if (!stream) {
        setRecError(userErrorFromUnknown(new Error("Camera stream is not ready")));
        return;
      }
      try {
        const recorder = new TakeRecorder();
        recorder.start(stream);
        recorderRef.current = recorder;
        const sessionId = createSessionId();
        await appendJournalEntry({
          sessionId,
          status: "recording",
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          presetId,
          partialPath: `memory/${sessionId}`,
          framesWritten: 0,
        });
        setRecElapsedMs(0);
        setRecording(true);
      } catch (err) {
        setRecError(userErrorFromUnknown(err));
      }
      return;
    }

    try {
      const stopped = await recorderRef.current?.stop();
      recorderRef.current = null;
      setRecording(false);
      if (!stopped || stopped.blob.size < 16) {
        setRecError(userErrorFromUnknown(new Error("Recording was empty — try again")));
        return;
      }
      const sessionId = createSessionId();
      const next: RecordedTake = {
        id: sessionId,
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        mimeType: stopped.mimeType,
        videoBlob: stopped.blob,
        videoUrl: URL.createObjectURL(stopped.blob),
        durationMs: stopped.durationMs,
        motion: stopped.motion,
        motionSource: "live",
        handProfile: settings.handProfile,
        presetId,
      };
      await appendJournalEntry({
        sessionId,
        status: "completed",
        startedAt: next.startedAt,
        updatedAt: next.endedAt,
        presetId,
        partialPath: `memory/${sessionId}`,
        framesWritten: stopped.motion.length,
      });
      if (take) revokeTake(take);
      setTake(next);
      setStage("analyzing");
      void persistTake(next);
    } catch (err) {
      setRecording(false);
      setRecError(userErrorFromUnknown(err));
    }
  };

  return (
    <div className="studio">
      <header className="studio-header">
        <div className="brand-row">
          <h1>Jadoo Studio</h1>
          <span className="status-pill">
            <span className="status-dot" aria-hidden />
            Offline · on-device
          </span>
        </div>
        <div className="header-actions">
          <button type="button" className="ghost" onClick={onResetOnboarding}>
            Redo onboarding
          </button>
        </div>
      </header>

      {recoverable.length > 0 && (
        <div className="recovery-banner">
          {recoverable.length} recoverable recording
          {recoverable.length > 1 ? "s" : ""} from a previous session (recovery UI TODO).
        </div>
      )}

      <div className="studio-layout">
        <aside className="sidebar">
          <section>
            <h2>Preset</h2>
            <select
              value={presetId}
              onChange={(e) => {
                const id = e.target.value as ProductPresetId;
                setPresetId(id);
                patchSettings({ presetId: id });
              }}
            >
              {listPresets().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <p className="muted small">
              {preset.width}×{preset.height} @ {preset.fps}fps
            </p>
          </section>

          <section>
            <h2>Performance</h2>
            <select
              value={perfId}
              onChange={(e) => {
                const id = e.target.value as PerformanceModeId;
                setPerfId(id);
                patchSettings({ performanceModeId: id });
              }}
            >
              {listPerformanceModes().map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <p className="muted small">{perf.description}</p>
          </section>

          <section>
            <h2>Take</h2>
            <p className="muted small">
              Record the clean camera first. The phone is added after you stop — post is more
              accurate than live overlay.
            </p>
            {take ? (
              <p className="muted small">
                Last take {formatDuration(take.durationMs)} ·{" "}
                {take.motionSource === "post" ? "analyzed offline" : "live sidecar"} ·{" "}
                {take.motion.length} frames
              </p>
            ) : (
              <p className="muted small">No take yet.</p>
            )}
            {archiveNote ? <p className="muted small">{archiveNote}</p> : null}
          </section>

          <section>
            <h2>Quality library</h2>
            <p className="muted small">
              Hands-up stills and raw takes are saved on disk so we can check composite quality.
            </p>
            {catalog.items.length === 0 ? (
              <p className="muted small">Nothing saved yet. Record a take or capture a selfie.</p>
            ) : (
              <div className="quality-list">
                {catalog.items.slice(0, 8).map((item) => (
                  <article key={item.id} className="quality-card">
                    {item.files.image ? (
                      <img src={qualityFileUrl(item.files.image)} alt={item.label} />
                    ) : null}
                    <p className="quality-card-title">{item.label}</p>
                    <p className="muted small">
                      {item.kind === "selfie" ? "Hands-up still" : "Raw camera take"} ·{" "}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                    {item.kind === "take" && item.files.video ? (
                      <button
                        type="button"
                        className="secondary full"
                        onClick={() => void openSavedTake(item)}
                      >
                        Open take
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
            <button type="button" className="secondary full" onClick={() => void refreshCatalog()}>
              Refresh library
            </button>
          </section>

          <section>
            <h2>Export</h2>
            <select value={exportId} onChange={(e) => setExportId(e.target.value as ExportPresetId)}>
              {listExportPresets().map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.label}
                </option>
              ))}
            </select>
            <button type="button" className="secondary full" disabled>
              Export (pipeline TODO)
            </button>
          </section>

          <section>
            <h2>Background</h2>
            <p className="muted small">
              Step fully out of the frame, capture the empty room, then step back.
              We subtract that plate so only you stay live.
            </p>
            <button
              type="button"
              className="secondary full"
              disabled={!ready || !live}
              onClick={() => {
                const video = videoRef.current;
                const box = previewRef.current;
                if (!video || !box) return;
                const plate = captureBackgroundPlate(video, box.clientWidth, box.clientHeight);
                if (!plate) return;
                setBgPlate(plate);
                if (bgMode === "live") setBgMode("freeze");
              }}
            >
              {bgPlate ? "Recapture empty room" : "Capture empty room"}
            </button>
            <label className="field-label" htmlFor="bg-mode">
              Use plate
            </label>
            <select
              id="bg-mode"
              value={bgMode}
              disabled={!bgPlate}
              onChange={(e) => setBgMode(e.target.value as BackgroundMode)}
            >
              <option value="live">Off — live camera</option>
              <option value="freeze">Freeze room — still plate, you move</option>
              <option value="image">Custom image behind you</option>
            </select>
            <input
              ref={bgFileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const img = new Image();
                img.onload = () => {
                  setBgImage(img);
                  if (bgPlate) setBgMode("image");
                };
                img.src = URL.createObjectURL(file);
              }}
            />
            <button
              type="button"
              className="secondary full"
              disabled={!bgPlate}
              onClick={() => bgFileRef.current?.click()}
            >
              {bgImage ? "Change backdrop image" : "Choose backdrop image"}
            </button>
            {bgPlate ? (
              <button
                type="button"
                className="secondary full"
                onClick={() => {
                  setBgPlate(null);
                  setBgImage(null);
                  setBgMode("live");
                }}
              >
                Clear background plate
              </button>
            ) : null}
          </section>

          <section>
            <h2>Phone overlay</h2>
            <label className="field-label" htmlFor="overlay-mode">
              What you hold
            </label>
            <select
              id="overlay-mode"
              value={settings.overlayMode}
              onChange={(e) => patchSettings({ overlayMode: parseOverlayMode(e.target.value) })}
            >
              <option value="virtual">Virtual 6.1″ phone</option>
              <option value="onDevice">iPhone screen on my phone</option>
            </select>
            <p className="muted small">
              {settings.overlayMode === "onDevice"
                ? "Hold any phone in a C-grip. An iPhone-like lock screen sits on its glass — your real chassis stays visible."
                : "A full virtual 6.1″ phone is placed in an empty C-grip."}
            </p>
          </section>

          <section>
            <h2>Vision crop</h2>
            <label className="field-label" htmlFor="vision-endpoint">
              RMBG service
            </label>
            <input
              id="vision-endpoint"
              type="url"
              placeholder="Local service on :8787"
              value={settings.visionEndpoint}
              onChange={(e) => patchSettings({ visionEndpoint: parseVisionEndpoint(e.target.value) })}
            />
            <p className="muted small">
              {isRemoteVisionUrl(settings.visionEndpoint)
                ? "This URL is remote — frames leave this machine."
                : "Uses the local RMBG-1.4 service (Render-ready). MediaPipe is the fallback."}
            </p>
          </section>

          <section>
            <h2>Hand scale</h2>
            <p className="muted small">
              {settings.handProfile
                ? `6.1″ phone = ${Math.round(settings.handProfile.phoneWidthPerPalmWidth * 100)}% of your live palm.`
                : "Using a typical adult palm. Retake the two-hand selfie for a tighter fit."}
            </p>
            <button type="button" className="secondary full" onClick={onResetOnboarding}>
              Retake hand selfie
            </button>
          </section>

          <section>
            <h2>Edit</h2>
            <div className="row gap">
              <button type="button" className="secondary" disabled={!history.canUndo}>
                Undo
              </button>
              <button type="button" className="secondary" disabled={!history.canRedo}>
                Redo
              </button>
            </div>
          </section>
        </aside>

        <main className="stage">
          {error ? <ErrorBanner error={error} onRetry={retry} /> : null}
          {recError ? <ErrorBanner error={recError} /> : null}
          <div className="stage-bar">
            <span>Composite preview</span>
            <span className="mono">
              {preset.width}×{preset.height} · {preset.fps} fps
            </span>
          </div>
          <div className="preview-wrap stage-preview" ref={previewRef}>
            <video
              ref={videoRefCallback}
              playsInline
              muted
              autoPlay
              className={`camera-preview${bgPlate && bgMode !== "live" && live ? " is-composited" : ""}${
                live ? "" : " is-parked"
              }`}
            />
            {take ? (
              <video
                ref={takeVideoRef}
                src={take.videoUrl}
                playsInline
                className={`camera-preview take-preview${live ? " is-parked" : ""}`}
                controls={stage === "review" || stage === "post"}
                muted={stage === "analyzing"}
              />
            ) : null}
            {live ? (
              <BackgroundComposite
                videoRef={videoRef}
                containerRef={previewRef}
                plate={bgPlate}
                mode={bgMode}
                replacement={bgImage}
              />
            ) : null}
            {showPhone ? (
              <>
                <Phone3DOverlay
                  tracking={previewTracking}
                  showWatermark={watermark}
                  overlayMode={settings.overlayMode}
                />
                <RealVideoFingerOverlay
                  tracking={previewTracking}
                  videoRef={overlayVideoRef}
                  containerRef={previewRef}
                  visionEndpoint={settings.visionEndpoint}
                />
              </>
            ) : null}
            {recording ? <div className="rec-badge">REC {formatDuration(recElapsedMs)}</div> : null}
            {stage === "analyzing" ? (
              <div className="analyze-overlay">
                Analyzing hands for post… {Math.round(analyzeRatio * 100)}%
              </div>
            ) : null}
            {live && !previewTracking?.phoneAnchor && ready && !error && !recording && (
              <div className="tracking-hint">
                {settings.overlayMode === "onDevice"
                  ? "Hold your other phone in a C-grip — the iPhone screen sits on its glass."
                  : "Hold a C-grip — thumb and pinky on the edges, fingers curled. A wave or pinch looks fake."}
              </div>
            )}
            {live && recording ? (
              <div className="tracking-hint">Recording clean camera — phone is added after you stop</div>
            ) : null}
            {stage === "review" ? (
              <div className="tracking-hint">Clean take — add the phone when you’re ready</div>
            ) : null}
          </div>
          <div className="transport">
            {live ? (
              <>
                <button
                  type="button"
                  className={recording ? "danger" : "primary"}
                  disabled={!ready}
                  onClick={() => void toggleRecord()}
                >
                  {recording ? "Stop" : "Record"}
                </button>
                <span className="muted">
                  {recording
                    ? `Clean camera · ${formatDuration(recElapsedMs)}`
                    : "Phone is a live guide only — not baked into the take"}
                </span>
              </>
            ) : null}
            {stage === "analyzing" ? (
              <span className="muted">Offline hand pass — this is the post-process</span>
            ) : null}
            {stage === "review" && take ? (
              <>
                <button type="button" onClick={() => setStage("post")}>
                  Add phone
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    downloadBlob(take.videoBlob, `jadoo-take-${take.id}.${takeExtension(take.mimeType)}`)
                  }
                >
                  Download raw
                </button>
                <button type="button" className="secondary" onClick={discardTake}>
                  Discard
                </button>
              </>
            ) : null}
            {stage === "post" && take ? (
              <>
                <button type="button" className="secondary" onClick={() => setStage("review")}>
                  Hide phone
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    downloadBlob(take.videoBlob, `jadoo-take-${take.id}.${takeExtension(take.mimeType)}`)
                  }
                >
                  Download raw
                </button>
                <button type="button" className="secondary" onClick={discardTake}>
                  Record another
                </button>
                <span className="muted">
                  Phone + fingers composited on the take
                  {take.motionSource === "post" ? " · offline track" : ""}
                </span>
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
