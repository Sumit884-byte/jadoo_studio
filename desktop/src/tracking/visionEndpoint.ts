// The Vite proxy only exists in dev; the packaged app talks to the local service directly.
const LOCAL_PROXY = import.meta.env.DEV ? "/__conjure/vision" : "http://127.0.0.1:8787";

export function parseVisionEndpoint(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

/** Empty setting talks to the local Vite/Render-ready service via proxy. */
export function resolveVisionBase(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "local") return LOCAL_PROXY;
  return trimmed;
}

export function isRemoteVisionUrl(endpoint: string): boolean {
  const base = resolveVisionBase(endpoint);
  if (base.startsWith("/")) return false;
  try {
    const url = new URL(base);
    return !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
