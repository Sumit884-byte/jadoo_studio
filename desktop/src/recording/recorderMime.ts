const CANDIDATES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4",
];

export function pickRecorderMime(
  isTypeSupported: (mime: string) => boolean = (mime) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime),
): string {
  return CANDIDATES.find((mime) => isTypeSupported(mime)) ?? "";
}

export function takeExtension(mimeType: string): string {
  return mimeType.includes("mp4") ? "mp4" : "webm";
}
