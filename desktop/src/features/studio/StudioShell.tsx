import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties } from "react";
import {
  Circle,
  Clapperboard,
  Download,
  EyeOff,
  Film,
  FolderOpen,
  Gauge,
  Hand,
  History,
  Image as ImageIcon,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Smartphone,
  Square,
  Undo2,
  Upload,
  Wand2,
} from "lucide-react";
import { AnimatedShinyText } from "@/components/magicui/animated-shiny-text";
import { BorderBeam } from "@/components/magicui/border-beam";
import { OptionCards } from "@/components/OptionCards";
import { PrivacyBadge } from "@/components/PrivacyBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Hint, OptionSelect, RailPanel, RailSection } from "./RailSection";
import { DeviceSwapEditor } from "./DeviceSwapEditor";
import { TakePlayer } from "./TakePlayer";
import { useTakeExport } from "./useTakeExport";
import { MAX_SWAP_SECONDS } from "../../deviceSwap/swapEngine";
import type { AppSettings, PhoneOverlayMode } from "../../core/settings";
import { saveSettings } from "../../core/settings";
import { landmarksToPhoneAnchor } from "../../tracking/phoneAnchor";
import { isRemoteVisionUrl, parseVisionEndpoint } from "../../tracking/visionEndpoint";
import { getPreset, listPresets } from "../../core/presets";
import {
  listPerformanceModes,
  PERFORMANCE_MODES,
} from "../../core/performance";
import { exportOptions, type ExportPresetId } from "../../core/exportPresets";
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

type Stage = "live" | "analyzing" | "review" | "post" | "swap";

const STAGE_TITLES: Record<Stage, string> = {
  live: "Live preview",
  analyzing: "Analyzing take",
  review: "Review take",
  post: "Take with phone",
  swap: "Replace device",
};

const OVERLAY_OPTIONS: { id: PhoneOverlayMode; label: string; description: string }[] = [
  {
    id: "virtual",
    label: "Virtual 6.1″ phone",
    description: "A full virtual phone is placed in an empty C-grip.",
  },
  {
    id: "onDevice",
    label: "iPhone screen on my phone",
    description: "Hold any phone. A lock screen sits on its glass; your real chassis stays visible.",
  },
];

const BACKGROUND_OPTIONS: { id: BackgroundMode; label: string }[] = [
  { id: "live", label: "Off — live camera" },
  { id: "freeze", label: "Freeze room — still plate, you move" },
  { id: "image", label: "Custom image behind you" },
];

const LIBRARY_LIMIT = 8;

export function StudioShell({ settings, onSettingsChange, onResetOnboarding }: Props) {
  const [presetId, setPresetId] = useState(settings.presetId);
  const [perfId, setPerfId] = useState(settings.performanceModeId);
  const [exportId, setExportId] = useState<ExportPresetId>("mp4_1080p");
  const previewRef = useRef<HTMLDivElement>(null);
  const takeVideoRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<TakeRecorder | null>(null);
  const sessionRef = useRef<{ id: string; startedAt: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [stage, setStage] = useState<Stage>("live");
  const [take, setTake] = useState<RecordedTake | null>(null);
  const [analyzeRatio, setAnalyzeRatio] = useState(0);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [takeAspect, setTakeAspect] = useState(16 / 9);
  const [recError, setRecError] = useState<UserFacingError | null>(null);
  const [catalog, setCatalog] = useState<QualityCatalog>(emptyCatalog);
  const [archiveNote, setArchiveNote] = useState<string | null>(null);
  const [history] = useState(() => new EditHistory());
  const [recoverable] = useState(() => listRecoverableSessions());
  const [visionDraft, setVisionDraft] = useState(settings.visionEndpoint);
  const remoteVision = isRemoteVisionUrl(settings.visionEndpoint);

  const preset = getPreset(presetId);
  const perf = PERFORMANCE_MODES[perfId];
  const { videoRef, videoRefCallback, error, ready, aspect: cameraAspect, retry, getStream } = useCameraStream();
  const license = useMemo(() => new StubLicenseService("free"), []);

  const [watermark, setWatermark] = useState(true);
  const [bgPlate, setBgPlate] = useState<HTMLCanvasElement | null>(null);
  const [bgMode, setBgMode] = useState<BackgroundMode>("live");
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const bgFileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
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
          take.durationMs,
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
    let holding = false;
    return take.motion.map((sample) => {
      if (!sample.landmarks?.length) {
        holding = false;
        return sample;
      }
      const phoneAnchor = landmarksToPhoneAnchor(sample.landmarks, settings.handProfile, {
        worldLandmarks: sample.worldLandmarks,
        handedness: sample.handedness,
        overlayMode: settings.overlayMode,
        aspect: takeAspect,
        holding,
      });
      holding = phoneAnchor !== null;
      return { ...sample, phoneAnchor };
    });
  }, [take, settings.handProfile, settings.overlayMode, takeAspect]);

  const postTracking =
    stage === "post" && take ? trackingAt(remappedMotion, playheadMs) : null;
  const previewTracking = live ? liveTracking : postTracking;
  const overlayVideoRef = live ? videoRef : takeVideoRef;
  const takeExport = useTakeExport(take, settings, watermark);
  const takeOpen = (stage === "review" || stage === "post") && take !== null;
  const exporting = takeExport.busy !== null;
  const showExport = takeOpen && (exporting || takeExport.result !== null);
  // The live layers also use the cutout service, so they step aside for the final render.
  const takeId = take?.id;
  // In one column the button that opened this can be far below the picture.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [stage, takeId, showExport]);

  // Turning the phone changes the picture, so an empty-room photo no longer lines up.
  useEffect(() => {
    setBgPlate(null);
    setBgMode("live");
  }, [cameraAspect]);

  const showPhone = live || (stage === "post" && !showExport);

  const patchSettings = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    saveSettings(next);
    onSettingsChange(next);
  };

  const commitVisionEndpoint = () => {
    const next = parseVisionEndpoint(visionDraft);
    if (next !== settings.visionEndpoint) patchSettings({ visionEndpoint: next });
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

  const importVideo = (file: File) => {
    if (take) revokeTake(take);
    const now = new Date().toISOString();
    setRecError(null);
    setTake({
      id: createSessionId(),
      startedAt: now,
      endedAt: now,
      mimeType: file.type || "video/mp4",
      videoBlob: file,
      videoUrl: URL.createObjectURL(file),
      durationMs: 0,
      motion: [],
      motionSource: "post",
      handProfile: settings.handProfile,
      presetId,
    });
    setStage("swap");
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
        const startedAt = new Date().toISOString();
        sessionRef.current = { id: sessionId, startedAt };
        await appendJournalEntry({
          sessionId,
          status: "recording",
          startedAt,
          updatedAt: startedAt,
          presetId,
          partialPath: `memory/${sessionId}`,
          framesWritten: 0,
        });
        setRecElapsedMs(0);
        setRecording(true);
      } catch (err) {
        void recorderRef.current?.stop().catch(() => undefined);
        recorderRef.current = null;
        sessionRef.current = null;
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
      // Close the journal entry opened at Record instead of leaving it stuck on "recording".
      const endedAt = new Date().toISOString();
      const session = sessionRef.current ?? {
        id: createSessionId(),
        startedAt: new Date(Date.now() - stopped.durationMs).toISOString(),
      };
      sessionRef.current = null;
      const sessionId = session.id;
      const next: RecordedTake = {
        id: sessionId,
        startedAt: session.startedAt,
        endedAt,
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
    <div className="flex h-dvh flex-col overflow-hidden stack:h-auto stack:min-h-dvh stack:overflow-visible">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-rail px-4 pointer-coarse:h-13 short:h-11 max-sm:px-3">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold tracking-tight">Conjure</h1>
          <PrivacyBadge remote={remoteVision} />
        </div>
        <Button variant="ghost" size="sm" onClick={onResetOnboarding}>
          <RotateCcw />
          <span className="max-sm:sr-only">Redo onboarding</span>
        </Button>
      </header>

      {recoverable.length > 0 && (
        <div className="flex items-center gap-2 border-b bg-secondary px-4 py-2 text-xs">
          <History className="size-4 text-muted-foreground" aria-hidden />
          {recoverable.length} recording{recoverable.length > 1 ? "s" : ""} from a previous session
          did not finish. Recovering {recoverable.length > 1 ? "them" : "it"} is not available yet.
        </div>
      )}

      {stage === "swap" && take ? (
        <DeviceSwapEditor
          key={take.id}
          videoUrl={take.videoUrl}
          durationMs={take.durationMs}
          name={`conjure-take-${take.id}`}
          visionEndpoint={settings.visionEndpoint}
          onClose={() => setStage("review")}
        />
      ) : null}

      {/* Stays mounted under the swap editor so the camera does not restart. */}
      <div
        className={`grid min-h-0 flex-1 grid-cols-[320px_minmax(0,1fr)] stack:grid-cols-[minmax(0,1fr)] stack:content-start${
          stage === "swap" ? " hidden" : ""
        }`}
      >
        <aside className="flex min-h-0 flex-col border-r bg-rail stack:order-2 stack:border-t stack:border-r-0">
          <Tabs defaultValue="scene" className="min-h-0 flex-1 gap-3">
            <div className="px-3 pt-3">
              <TabsList className="w-full">
                <TabsTrigger value="scene">Scene</TabsTrigger>
                <TabsTrigger value="setup">Setup</TabsTrigger>
                <TabsTrigger value="takes">Takes</TabsTrigger>
              </TabsList>
            </div>

            <RailPanel value="scene">
              <RailSection title="Phone overlay" icon={Smartphone}>
                <OptionCards
                  name="overlay-mode"
                  legend="What you hold"
                  value={settings.overlayMode}
                  options={OVERLAY_OPTIONS}
                  onChange={(overlayMode) => patchSettings({ overlayMode })}
                />
              </RailSection>

              <RailSection title="Background" icon={ImageIcon}>
                <Hint>
                  Step fully out of the frame, capture the empty room, then step back. We subtract
                  that plate so only you stay live.
                </Hint>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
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
                </Button>
                {bgPlate ? (
                  <>
                    <OptionSelect
                      label="Use plate"
                      value={bgMode}
                      options={BACKGROUND_OPTIONS}
                      onChange={setBgMode}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => bgFileRef.current?.click()}
                    >
                      {bgImage ? "Change backdrop image" : "Choose backdrop image"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setBgPlate(null);
                        setBgImage(null);
                        setBgMode("live");
                      }}
                    >
                      Clear background plate
                    </Button>
                  </>
                ) : null}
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
                    const url = URL.createObjectURL(file);
                    img.onload = () => {
                      URL.revokeObjectURL(url);
                      setBgImage(img);
                      if (bgPlate) setBgMode("image");
                    };
                    img.onerror = () => URL.revokeObjectURL(url);
                    img.src = url;
                  }}
                />
              </RailSection>

              <RailSection title="Hand scale" icon={Hand}>
                <Hint>
                  {settings.handProfile
                    ? `6.1″ phone = ${Math.round(settings.handProfile.phoneWidthPerPalmWidth * 100)}% of your live palm.`
                    : "Using a typical adult palm. Retake the two-hand selfie for a tighter fit."}
                </Hint>
                <Button variant="secondary" size="sm" className="w-full" onClick={onResetOnboarding}>
                  Retake hand selfie
                </Button>
              </RailSection>
            </RailPanel>

            <RailPanel value="setup">
              <RailSection title="Preset" icon={SlidersHorizontal}>
                <OptionSelect
                  label="What you are making"
                  value={presetId}
                  options={listPresets()}
                  onChange={(id) => {
                    setPresetId(id);
                    patchSettings({ presetId: id });
                  }}
                />
                <Hint>{preset.description}</Hint>
              </RailSection>

              <RailSection title="Performance" icon={Gauge}>
                <OptionSelect
                  label="Mode"
                  value={perfId}
                  options={listPerformanceModes()}
                  onChange={(id) => {
                    setPerfId(id);
                    patchSettings({ performanceModeId: id });
                  }}
                />
                <Hint>{perf.description}</Hint>
              </RailSection>

              <RailSection title="Vision crop" icon={Scissors}>
                <Label htmlFor="vision-endpoint" className="text-xs text-muted-foreground">
                  RMBG service
                </Label>
                <Input
                  id="vision-endpoint"
                  type="url"
                  className="h-8"
                  placeholder="Local service on :8787"
                  value={visionDraft}
                  onChange={(e) => setVisionDraft(e.target.value)}
                  onBlur={commitVisionEndpoint}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitVisionEndpoint();
                  }}
                />
                {isRemoteVisionUrl(visionDraft) ? (
                  <p className="text-xs text-danger">
                    This URL is remote — frames leave this machine.
                  </p>
                ) : (
                  <Hint>
                    Uses the local RMBG-1.4 service (Render-ready). MediaPipe is the fallback.
                  </Hint>
                )}
              </RailSection>
            </RailPanel>

            <RailPanel value="takes">
              <RailSection title="Current take" icon={Clapperboard}>
                <Hint>
                  {take
                    ? `${formatDuration(take.durationMs)} · ${
                        take.motionSource === "post" ? "analyzed offline" : "live sidecar"
                      } · ${take.motion.length} frames`
                    : "No take yet. Record the clean camera first; the phone is added after you stop."}
                </Hint>
                {archiveNote ? <Hint>{archiveNote}</Hint> : null}
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={recording || stage === "analyzing"}
                  onClick={() => importRef.current?.click()}
                >
                  <Upload />
                  Open a video to replace its device
                </Button>
                <input
                  ref={importRef}
                  type="file"
                  accept="video/*"
                  hidden
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) importVideo(file);
                  }}
                />
              </RailSection>

              <RailSection title="Quality library" icon={FolderOpen}>
                <Hint>
                  Hands-up stills and raw takes are saved on disk so we can check composite quality.
                </Hint>
                {catalog.items.length === 0 ? (
                  <p className="rounded-md border border-dashed px-3 py-5 text-center text-xs text-muted-foreground">
                    Nothing saved yet. Record a take or capture a selfie.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {catalog.items.slice(0, LIBRARY_LIMIT).map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center gap-3 rounded-md border bg-background p-2"
                      >
                        {item.files.image ? (
                          <img
                            src={qualityFileUrl(item.files.image)}
                            alt=""
                            className="h-10 w-16 shrink-0 rounded-sm object-cover"
                          />
                        ) : (
                          <span className="grid h-10 w-16 shrink-0 place-items-center rounded-sm bg-secondary">
                            <Film className="size-4 text-muted-foreground" aria-hidden />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium" title={item.label}>
                            {item.label}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(item.createdAt).toLocaleString(undefined, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </p>
                        </div>
                        {item.kind === "take" && item.files.video ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            aria-label={`Open ${item.label}`}
                            disabled={recording || stage === "analyzing"}
                            onClick={() => void openSavedTake(item)}
                          >
                            Open
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                {catalog.items.length > LIBRARY_LIMIT ? (
                  <Hint>
                    Showing the latest {LIBRARY_LIMIT} of {catalog.items.length}.
                  </Hint>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => void refreshCatalog()}
                >
                  <RefreshCw />
                  Refresh library
                </Button>
              </RailSection>

              <RailSection title="Export" icon={Download}>
                <OptionSelect
                  label="Format"
                  value={exportId}
                  options={exportOptions()}
                  disabled={exporting}
                  onChange={setExportId}
                />
                {takeExport.busy ? (
                  <>
                    <Progress value={takeExport.busy.ratio * 100} aria-label={takeExport.busy.label} />
                    <Hint>
                      {takeExport.busy.label} · {Math.round(takeExport.busy.ratio * 100)}%
                    </Hint>
                    <Button variant="secondary" size="sm" className="w-full" onClick={takeExport.clear}>
                      Cancel
                    </Button>
                  </>
                ) : takeExport.result && take ? (
                  <>
                    <Button
                      size="sm"
                      className="w-full"
                      onClick={() =>
                        takeExport.result &&
                        downloadBlob(takeExport.result.blob, `conjure-${take.id}-phone.${takeExport.result.extension}`)
                      }
                    >
                      <Download />
                      Save video
                    </Button>
                    <Button variant="ghost" size="sm" className="w-full" onClick={takeExport.clear}>
                      Back to the take
                    </Button>
                    <Hint>{takeExport.result.note}</Hint>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={!takeOpen}
                      onClick={() => {
                        takeVideoRef.current?.pause();
                        void takeExport.start(exportId);
                      }}
                    >
                      <Download />
                      Export with phone
                    </Button>
                    <Hint>
                      {takeOpen
                        ? `Every frame is redrawn at full quality, so it is slower than the preview. Up to ${MAX_SWAP_SECONDS} seconds, no sound, not mirrored.`
                        : "Record or open a take first."}
                    </Hint>
                  </>
                )}
                {takeExport.error ? (
                  <p role="alert" className="text-xs text-danger">
                    {takeExport.error}
                  </p>
                ) : null}
              </RailSection>
            </RailPanel>
          </Tabs>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 max-sm:p-3 short:gap-2 short:p-2">
          {error ? <ErrorBanner error={error} onRetry={retry} /> : null}
          {recError ? <ErrorBanner error={recError} /> : null}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium whitespace-nowrap text-foreground">
              {!showExport ? STAGE_TITLES[stage] : exporting ? "Exporting take" : "Exported video"}
            </span>
            <div className="flex items-center gap-1">
              <span className="mr-2 font-mono whitespace-nowrap max-[23rem]:hidden">
                {preset.width}×{preset.height} · {preset.fps} fps
              </span>
              <Button variant="ghost" size="icon-xs" aria-label="Undo" disabled={!history.canUndo}>
                <Undo2 />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="Redo" disabled={!history.canRedo}>
                <Redo2 />
              </Button>
            </div>
          </div>
          <div
            className="preview-wrap stage-preview shrink-0"
            style={{ "--ar": live ? cameraAspect : takeAspect } as CSSProperties}
            ref={previewRef}
          >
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
                onLoadedMetadata={(e) => {
                  const { videoWidth, videoHeight } = e.currentTarget;
                  if (videoWidth && videoHeight) setTakeAspect(videoWidth / videoHeight);
                }}
                className={`camera-preview take-preview${live ? " is-parked" : ""}`}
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
                  videoRef={overlayVideoRef}
                />
                <RealVideoFingerOverlay
                  tracking={previewTracking}
                  videoRef={overlayVideoRef}
                  containerRef={previewRef}
                  visionEndpoint={settings.visionEndpoint}
                />
              </>
            ) : null}
            {showExport ? (
              <div className="absolute inset-0 z-[7] bg-black">
                {takeExport.result ? (
                  <video
                    src={takeExport.result.url}
                    className="size-full object-contain"
                    aria-label="Exported video"
                    controls
                    loop
                    autoPlay
                    muted
                    playsInline
                  />
                ) : (
                  <canvas ref={takeExport.canvasRef} className="size-full object-contain" aria-label="Frame being exported" />
                )}
              </div>
            ) : null}
            {recording ? (
              <>
                <Badge variant="destructive" className="absolute top-3 left-3 z-[6] font-mono dark:bg-destructive">
                  <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden />
                  REC {formatDuration(recElapsedMs)}
                </Badge>
                <BorderBeam
                  size={160}
                  duration={5}
                  borderWidth={2}
                  colorFrom="#ffb3ad"
                  colorTo="#e5384b"
                  className="z-[6]"
                />
              </>
            ) : null}
            {stage === "analyzing" ? (
              <div className="absolute inset-0 z-[6] grid place-items-center bg-background/70">
                <div className="w-64 max-w-[85%] space-y-3 text-center">
                  <AnimatedShinyText className="text-sm font-medium dark:text-foreground/70">
                    Analyzing hands for post…
                  </AnimatedShinyText>
                  <Progress value={analyzeRatio * 100} aria-label="Hand analysis" />
                  <p className="font-mono text-xs text-muted-foreground">
                    {Math.round(analyzeRatio * 100)}%
                  </p>
                </div>
              </div>
            ) : null}
            {live && !previewTracking?.phoneAnchor && ready && !error && !recording && (
              <div className="preview-note">
                {settings.overlayMode === "onDevice"
                  ? "Hold your other phone in a C-grip — the iPhone screen sits on its glass."
                  : "Hold a C-grip — thumb and pinky on the edges, fingers curled. A wave or pinch looks fake."}
              </div>
            )}
            {live && recording ? (
              <div className="preview-note">Recording clean camera — phone is added after you stop</div>
            ) : null}
          </div>
          {takeOpen && take && !showExport ? (
            <TakePlayer
              videoRef={takeVideoRef}
              src={take.videoUrl}
              durationMs={take.durationMs}
              playheadMs={playheadMs}
            />
          ) : null}
          <div className="flex min-h-10 flex-wrap items-center justify-center gap-3">
            {live ? (
              <>
                <Button
                  variant="destructive"
                  size="lg"
                  className="dark:bg-destructive dark:hover:bg-destructive/90"
                  disabled={!ready}
                  onClick={() => void toggleRecord()}
                >
                  {recording ? <Square className="fill-current" /> : <Circle className="fill-current" />}
                  {recording ? "Stop" : "Record"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {recording
                    ? "Clean camera only"
                    : "Phone is a live guide only — not baked into the take"}
                </span>
              </>
            ) : null}
            {stage === "analyzing" ? (
              <span className="text-xs text-muted-foreground">
                Replaying the take to track your hands more accurately
              </span>
            ) : null}
            {takeOpen && take && !showExport ? (
              <>
                {stage === "review" ? (
                  <Button size="lg" onClick={() => setStage(take.motion.length > 0 ? "post" : "analyzing")}>
                    <Smartphone />
                    Add phone
                  </Button>
                ) : (
                  <Button size="lg" variant="secondary" onClick={() => setStage("review")}>
                    <EyeOff />
                    Hide phone
                  </Button>
                )}
                <Button size="lg" variant="secondary" onClick={() => {
                    takeExport.clear();
                    setStage("swap");
                  }}>
                  <Wand2 />
                  Replace device
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() =>
                    downloadBlob(take.videoBlob, `conjure-take-${take.id}.${takeExtension(take.mimeType)}`)
                  }
                >
                  <Download />
                  Download raw
                </Button>
                <Button size="lg" variant="ghost" onClick={discardTake}>
                  {stage === "review" ? "Discard" : "Record another"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {stage === "review"
                    ? "Clean take — add the phone when you’re ready"
                    : `Phone + fingers composited on the take${
                        take.motionSource === "post" ? " · offline track" : ""
                      }`}
                </span>
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
