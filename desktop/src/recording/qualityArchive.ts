import { invoke } from "@tauri-apps/api/core";
import type { HandProfile } from "../tracking/handProfile";
import type { HandLandmark } from "../tracking/types";
import { takeExtension } from "./recorderMime";
import { captureStamp, sanitizeCapturePath } from "./qualityPaths";
import {
  emptyCatalog,
  upsertCatalogItem,
  type HandsUpMeta,
  type QualityCatalog,
  type QualityItem,
} from "./qualityTypes";
import type { RecordedTake } from "./takeTypes";

const DEV_PREFIX = "/__conjure/captures";

async function putDevFile(relativePath: string, body: Blob | string): Promise<boolean> {
  const path = sanitizeCapturePath(relativePath);
  const payload = typeof body === "string" ? new Blob([body], { type: "application/json" }) : body;
  try {
    const res = await fetch(`${DEV_PREFIX}/file?path=${encodeURIComponent(path)}`, {
      method: "PUT",
      body: payload,
    });
    const type = res.headers.get("content-type") ?? "";
    return res.ok && type.includes("application/json");
  } catch {
    return false;
  }
}

async function putTauriFile(relativePath: string, bytes: Uint8Array): Promise<boolean> {
  try {
    await invoke("save_quality_file", {
      relativePath: sanitizeCapturePath(relativePath),
      data: Array.from(bytes),
    });
    return true;
  } catch {
    return false;
  }
}

async function writeFile(relativePath: string, body: Blob | string): Promise<void> {
  if (await putDevFile(relativePath, body)) return;
  const blob = typeof body === "string" ? new Blob([body]) : body;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (await putTauriFile(relativePath, bytes)) return;
  throw new Error("Could not save the capture on disk");
}

export async function loadQualityCatalog(): Promise<QualityCatalog> {
  try {
    const res = await fetch(`${DEV_PREFIX}/catalog`);
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.includes("application/json")) return (await res.json()) as QualityCatalog;
  } catch {
    /* try Tauri */
  }
  try {
    const raw = await invoke<string>("read_quality_catalog");
    return JSON.parse(raw) as QualityCatalog;
  } catch {
    return emptyCatalog();
  }
}

export async function loadQualityBlob(relativePath: string): Promise<Blob> {
  const path = sanitizeCapturePath(relativePath);
  try {
    const res = await fetch(`${DEV_PREFIX}/file?path=${encodeURIComponent(path)}`);
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && !type.includes("text/html")) return await res.blob();
  } catch {
    /* try Tauri */
  }
  const data = await invoke<number[]>("read_quality_file", { relativePath: path });
  return new Blob([new Uint8Array(data)]);
}

export function qualityFileUrl(relativePath: string): string {
  return `${DEV_PREFIX}/file?path=${encodeURIComponent(sanitizeCapturePath(relativePath))}`;
}

async function writeCatalog(catalog: QualityCatalog): Promise<void> {
  const json = JSON.stringify(catalog, null, 2);
  try {
    const res = await fetch(`${DEV_PREFIX}/catalog`, { method: "PUT", body: json });
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.includes("application/json")) return;
  } catch {
    /* try file write */
  }
  await writeFile("catalog.json", json);
}

// A take is saved twice (live sidecar, then offline retrack). Run saves in order so the
// older one cannot land last and overwrite the newer motion file or catalog row.
let saveQueue: Promise<unknown> = Promise.resolve();

function enqueueSave<T>(job: () => Promise<T>): Promise<T> {
  const run = saveQueue.then(job, job);
  saveQueue = run.catch(() => undefined);
  return run;
}

async function upsertItem(item: QualityItem): Promise<QualityItem> {
  const catalog = await loadQualityCatalog();
  await writeCatalog(upsertCatalogItem(catalog, item));
  return item;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(",", 2);
  const mime = header.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function saveHandsUpCapture(input: {
  id?: string;
  photoDataUrl: string;
  profile: HandProfile;
  hands: HandLandmark[][];
}): Promise<QualityItem> {
  return enqueueSave(() => writeHandsUpCapture(input));
}

async function writeHandsUpCapture(input: {
  id?: string;
  photoDataUrl: string;
  profile: HandProfile;
  hands: HandLandmark[][];
}): Promise<QualityItem> {
  const id = input.id ?? crypto.randomUUID();
  const stamp = captureStamp(new Date(), id);
  const image = `selfies/${stamp}-hands-up.jpg`;
  const metaPath = `selfies/${stamp}-hands-up.json`;
  const meta: HandsUpMeta = {
    kind: "selfie",
    capturedAt: new Date().toISOString(),
    pose: "hands-up-spread",
    profile: input.profile,
    hands: input.hands,
  };
  await writeFile(image, dataUrlToBlob(input.photoDataUrl));
  await writeFile(metaPath, JSON.stringify(meta, null, 2));
  return upsertItem({
    id,
    kind: "selfie",
    createdAt: meta.capturedAt,
    label: "Hands up, fingers spread",
    files: { image, meta: metaPath },
    handProfile: input.profile,
  });
}

export function saveTakeCapture(take: RecordedTake): Promise<QualityItem> {
  return enqueueSave(() => writeTakeCapture(take));
}

async function writeTakeCapture(take: RecordedTake): Promise<QualityItem> {
  const stamp = captureStamp(new Date(take.startedAt), take.id);
  const ext = takeExtension(take.mimeType);
  const video = `takes/${stamp}-raw.${ext}`;
  const motion = `takes/${stamp}-motion.json`;
  await writeFile(video, take.videoBlob);
  await writeFile(
    motion,
    JSON.stringify(
      {
        id: take.id,
        startedAt: take.startedAt,
        endedAt: take.endedAt,
        durationMs: take.durationMs,
        motionSource: take.motionSource,
        handProfile: take.handProfile,
        presetId: take.presetId,
        samples: take.motion,
      },
      null,
      2,
    ),
  );
  return upsertItem({
    id: take.id,
    kind: "take",
    createdAt: take.startedAt,
    label: `Raw take · ${Math.round(take.durationMs / 1000)}s`,
    files: { video, motion },
    durationMs: take.durationMs,
    motionSource: take.motionSource,
    frameCount: take.motion.length,
    mimeType: take.mimeType,
    presetId: take.presetId,
    handProfile: take.handProfile,
  });
}
