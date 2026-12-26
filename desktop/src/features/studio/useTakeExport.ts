import { useCallback, useEffect, useRef, useState } from "react";
import type { ExportPresetId } from "../../core/exportPresets";
import type { AppSettings } from "../../core/settings";
import { ExportCancelled } from "../../export/encodeVideo";
import { exportPhoneTake } from "../../phoneRender/renderPhoneTake";
import type { RecordedTake } from "../../recording/takeTypes";

const PHASES = { hand: "Following the hand", fingers: "Placing the fingers", rendering: "Drawing the phone" };

export interface TakeExportState {
  busy: { label: string; ratio: number } | null;
  result: { blob: Blob; url: string; extension: "mp4" | "webm"; note: string } | null;
  error: string | null;
}

const IDLE: TakeExportState = { busy: null, result: null, error: null };

/** Runs the final phone render for the open take and holds its result until the take changes. */
export function useTakeExport(take: RecordedTake | null, settings: AppSettings, watermark: boolean) {
  const [state, setState] = useState<TakeExportState>(IDLE);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const takeId = take?.id;

  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
      setState(IDLE);
    },
    [takeId],
  );

  const url = state.result?.url;
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const start = useCallback(
    async (preset: ExportPresetId) => {
      if (!take || abortRef.current) return;
      const abort = new AbortController();
      abortRef.current = abort;
      setState({ ...IDLE, busy: { label: PHASES.hand, ratio: 0 } });
      try {
        const done = await exportPhoneTake(
          {
            videoUrl: take.videoUrl,
            durationMs: take.durationMs,
            motion: take.motion,
            handProfile: settings.handProfile,
            overlayMode: settings.overlayMode,
            watermark,
            visionEndpoint: settings.visionEndpoint,
            preset,
          },
          (p, frame) => {
            if (abort.signal.aborted) return;
            const canvas = canvasRef.current;
            if (frame && canvas) {
              if (canvas.width !== frame.width || canvas.height !== frame.height) {
                canvas.width = frame.width;
                canvas.height = frame.height;
              }
              canvas.getContext("2d")?.drawImage(frame, 0, 0);
            }
            setState({
              ...IDLE,
              busy: { label: PHASES[p.phase], ratio: p.ratio },
            });
          },
          abort.signal,
        );
        if (abort.signal.aborted) return;
        setState({ ...IDLE, result: { ...done, url: URL.createObjectURL(done.blob) } });
      } catch (err) {
        if (abort.signal.aborted || err instanceof ExportCancelled) return;
        setState({ ...IDLE, error: err instanceof Error ? err.message : "The export did not finish" });
      } finally {
        if (abortRef.current === abort) abortRef.current = null;
      }
    },
    [take, settings, watermark],
  );

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState(IDLE);
  }, []);

  return { ...state, canvasRef, start, clear };
}
