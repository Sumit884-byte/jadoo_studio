import { muxMp4 } from "./mp4Muxer";
import { muxWebm } from "./webmMuxer";

/** Writes finished frames to a video file on this machine. Shared by the phone export and Replace device. */

export class ExportCancelled extends Error {}

export interface EncodeJob {
  width: number;
  height: number;
  fps: number;
  count: number;
  /** Return the finished picture for one frame, exactly width × height. */
  draw: (index: number) => Promise<HTMLCanvasElement>;
  signal: AbortSignal;
}

export interface EncodedVideo {
  blob: Blob;
  extension: "mp4" | "webm";
}

interface Choice {
  config: VideoEncoderConfig;
  webm: "V_VP9" | "V_VP8" | null;
}

const H264 = ["avc1.640028", "avc1.64002a", "avc1.4d0028", "avc1.42e028"];
const WEBM = [
  { codec: "vp09.00.40.08", id: "V_VP9" as const },
  { codec: "vp8", id: "V_VP8" as const },
];

/** Lets the page update. A message, not a timer: timers slow to one a second when the window is hidden. */
export const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

async function pickEncoder(width: number, height: number, framerate: number): Promise<Choice> {
  if (typeof VideoEncoder === "undefined") {
    throw new Error("This app version cannot write video. Update the system or use Chrome.");
  }
  const works = async (config: VideoEncoderConfig) => {
    try {
      return (await VideoEncoder.isConfigSupported(config)).supported === true;
    } catch {
      return false;
    }
  };
  const base = { width, height, framerate, latencyMode: "quality" as const, bitrate: Math.round(width * height * framerate * 0.2) };
  for (const codec of H264) {
    const config: VideoEncoderConfig = { ...base, codec, avc: { format: "avc" } };
    if (await works(config)) return { config, webm: null };
  }
  for (const { codec, id } of WEBM) {
    const config: VideoEncoderConfig = { ...base, codec };
    if (await works(config)) return { config, webm: id };
  }
  throw new Error("No video encoder is available here");
}

function bytesOf(source: AllowSharedBufferSource): Uint8Array {
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice()
    : new Uint8Array(source).slice();
}

export async function encodeVideo(job: EncodeJob): Promise<EncodedVideo> {
  const { width, height, fps, count, signal } = job;
  const { config, webm } = await pickEncoder(width, height, fps);
  const chunks: { data: Uint8Array; timeUs: number; key: boolean }[] = [];
  let description: Uint8Array | null = null;
  let colorSpace: VideoColorSpaceInit | null = null;
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, timeUs: chunk.timestamp, key: chunk.type === "key" });
      if (meta?.decoderConfig?.description) description = bytesOf(meta.decoderConfig.description);
      if (meta?.decoderConfig?.colorSpace) colorSpace = meta.decoderConfig.colorSpace;
    },
    error: (e) => {
      failure = e;
    },
  });
  encoder.configure(config);
  try {
    for (let i = 0; i < count; i += 1) {
      if (signal.aborted) throw new ExportCancelled();
      if (failure) throw failure;
      const frame = new VideoFrame(await job.draw(i), {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      encoder.encode(frame, { keyFrame: i % Math.round(fps * 2) === 0 });
      frame.close();
      // An encoder that failed stops draining its queue, so check for that while waiting.
      while (encoder.encodeQueueSize > 4 && !failure) await breathe();
      await breathe();
    }
    if (signal.aborted) throw new ExportCancelled();
    if (failure) throw failure;
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (webm) {
    const bytes = muxWebm(
      chunks.map((c) => ({ data: c.data, timeMs: c.timeUs / 1000, key: c.key })),
      { width, height, codec: webm, durationMs: (count * 1000) / fps },
    );
    return { blob: new Blob([bytes as BlobPart], { type: "video/webm" }), extension: "webm" };
  }
  if (!description) throw new Error("The H.264 encoder did not describe its output");
  const bytes = muxMp4(
    chunks.map((c) => ({ data: c.data, frame: Math.round((c.timeUs * fps) / 1e6), key: c.key })),
    { width, height, fps, description, colorSpace },
  );
  return { blob: new Blob([bytes as BlobPart], { type: "video/mp4" }), extension: "mp4" };
}
