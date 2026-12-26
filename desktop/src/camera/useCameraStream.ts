import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefCallback,
  type RefObject,
} from "react";
import type { UserFacingError } from "../core/errors";
import { userError, userErrorFromUnknown } from "../core/errors";

export interface UseCameraStreamOptions {
  /** When false, camera is off (no getUserMedia). Default true. */
  enabled?: boolean;
}

export interface UseCameraStreamResult {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Pass to <video ref={...}> so the stream binds when the element mounts. */
  videoRefCallback: RefCallback<HTMLVideoElement>;
  error: UserFacingError | null;
  ready: boolean;
  /** Width over height of the live picture. Changes when a phone is turned. */
  aspect: number;
  retry: () => void;
  getStream: () => MediaStream | null;
}

async function bindStreamToVideo(
  el: HTMLVideoElement,
  stream: MediaStream,
): Promise<void> {
  if (el.srcObject !== stream) el.srcObject = stream;
  try {
    await el.play();
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "AbortError" && el.srcObject === stream) {
      await el.play();
      return;
    }
    throw err;
  }
}

export function useCameraStream(options: UseCameraStreamOptions = {}): UseCameraStreamResult {
  const enabled = options.enabled ?? true;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<UserFacingError | null>(null);
  const [ready, setReady] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const [attempt, setAttempt] = useState(0);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
  }, []);

  const attachIfPossible = useCallback(async () => {
    const el = videoRef.current;
    const stream = streamRef.current;
    if (!el || !stream) return;
    try {
      await bindStreamToVideo(el, stream);
      setReady(true);
    } catch (e) {
      setError(userErrorFromUnknown(e));
      setReady(false);
    }
  }, []);

  const videoRefCallback: RefCallback<HTMLVideoElement> = useCallback(
    (node) => {
      videoRef.current = node;
      if (node && streamRef.current) {
        void attachIfPossible();
      } else if (!node) {
        setReady(false);
      }
    },
    [attachIfPossible],
  );

  useEffect(() => {
    if (!enabled) {
      stop();
      setError(null);
      return;
    }

    let cancelled = false;
    setError(null);
    setReady(false);

    // Browsers leave mediaDevices out entirely on plain http pages.
    if (!navigator.mediaDevices) {
      setError(userError("camera_needs_https"));
      return;
    }

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        await attachIfPossible();
        if (!cancelled && videoRef.current?.srcObject) setReady(true);
      } catch (e) {
        if (!cancelled) setError(userErrorFromUnknown(e));
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [attempt, stop, enabled, attachIfPossible]);

  useEffect(() => {
    const el = videoRef.current;
    if (!ready || !el) return;
    const sync = () => {
      if (el.videoWidth && el.videoHeight) setAspect(el.videoWidth / el.videoHeight);
    };
    sync();
    el.addEventListener("loadedmetadata", sync);
    el.addEventListener("resize", sync);
    return () => {
      el.removeEventListener("loadedmetadata", sync);
      el.removeEventListener("resize", sync);
    };
  }, [ready]);

  const retry = useCallback(() => {
    stop();
    setAttempt((a) => a + 1);
  }, [stop]);

  const getStream = useCallback(() => streamRef.current, []);

  return { videoRef, videoRefCallback, error, ready, aspect, retry, getStream };
}
