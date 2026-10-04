const ALLOWED_PREFIX = /^(selfies|takes)\//;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

export function captureStamp(now = new Date(), id = "id"): string {
  const iso = now.toISOString().replace(/[:.]/g, "-").replace("Z", "");
  const short = id.replace(/[^A-Za-z0-9-]/g, "").slice(0, 8) || "id";
  return `${iso}-${short}`;
}

export function sanitizeCapturePath(relativePath: string): string {
  const trimmed = relativePath.replace(/^\/+/, "");
  if (trimmed === "catalog.json") return trimmed;
  if (trimmed.includes("..") || trimmed.includes("\\") || !ALLOWED_PREFIX.test(trimmed)) {
    throw new Error(`Unsafe capture path: ${relativePath}`);
  }
  const parts = trimmed.split("/");
  if (parts.some((part) => !SAFE_SEGMENT.test(part))) {
    throw new Error(`Unsafe capture path: ${relativePath}`);
  }
  return trimmed;
}
