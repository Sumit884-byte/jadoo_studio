import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ArrowLeft, Download, Eye, Image as ImageIcon, ImagePlus, RotateCw, ScanSearch, SlidersHorizontal, Smartphone, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { exportOptions, type ExportPresetId } from "../../core/exportPresets";
import { DEFAULT_LOOK, type SwapLook } from "../../deviceSwap/composite";
import { drawGenericPhone, mergePhotos, rectify, textureSize, type Pixels } from "../../deviceSwap/deviceImage";
import { isConvexQuad, stretchBetween, type Quad } from "../../deviceSwap/geometry";
import {
  askForLook,
  exportSwap,
  findDevice,
  FrameSource,
  MAX_SWAP_SECONDS,
  SwapCancelled,
  SwapRenderer,
  type ExportResult,
  trackDevice,
  visionFeatures,
  type SwapJob,
} from "../../deviceSwap/swapEngine";
import { weakestSpot, type TrackedFrame } from "../../deviceSwap/trackPlan";
import { downloadBlob, formatDuration } from "../../recording/takeTypes";
import { isRemoteVisionUrl } from "../../tracking/visionEndpoint";
import { QuadEditor } from "./QuadEditor";
import { Hint, OptionSelect, RailSection } from "./RailSection";

interface Props {
  videoUrl: string;
  durationMs: number;
  name: string;
  visionEndpoint: string;
  onClose: () => void;
}

interface Photo {
  id: string;
  pixels: ImageData;
  quad: Quad;
}

const MAX_PHOTOS = 5;
const PHOTO_EDGE = 1600;

function centeredQuad(w: number, h: number, aspect = 0.48): Quad {
  const height = Math.min(h * 0.7, (w * 0.7) / aspect);
  const width = height * aspect;
  const x = (w - width) / 2;
  const y = (h - height) / 2;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

async function readPhoto(file: File): Promise<ImageData> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const LOOK_FIELDS: { key: keyof SwapLook; label: string; min: number; max: number; step: number }[] = [
  { key: "brightness", label: "Brightness", min: 0.4, max: 1.6, step: 0.02 },
  { key: "reflections", label: "Real reflections kept", min: 0, max: 1, step: 0.05 },
  { key: "roundness", label: "Corner roundness", min: 0, max: 0.4, step: 0.01 },
  { key: "cover", label: "Cover old edges", min: 0, max: 0.08, step: 0.002 },
];

/** Replace a flat device in a take with one from the user's photos. Runs on this machine; only the look assistant sends a frame out. */
export function DeviceSwapEditor({ videoUrl, durationMs, name, visionEndpoint, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [source, setSource] = useState<FrameSource | null>(null);
  const [depth, setDepth] = useState<boolean | null>(null);
  const [canFind, setCanFind] = useState(false);
  const [finding, setFinding] = useState(false);
  const [canAsk, setCanAsk] = useState(false);
  const [asking, setAsking] = useState(false);
  const [wish, setWish] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);
  const [marks, setMarks] = useState<Map<number, Quad>>(new Map());
  const [track, setTrack] = useState<TrackedFrame[] | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [look, setLook] = useState<SwapLook>(DEFAULT_LOOK);
  const [busy, setBusy] = useState<{ label: string; ratio: number } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<(ExportResult & { url: string }) | null>(null);
  const [preset, setPreset] = useState<ExportPresetId>("mp4_1080p");

  const photo = photos.find((p) => p.id === editing) ?? null;

  useEffect(() => {
    let gone = false;
    let opened: FrameSource | null = null;
    FrameSource.open(videoUrl, durationMs)
      .then((next) => {
        opened = next;
        if (gone) next.dispose();
        else setSource(next);
      })
      .catch((err: unknown) => {
        if (!gone) setMessage(err instanceof Error ? err.message : "Could not open this video");
      });
    return () => {
      gone = true;
      abortRef.current?.abort();
      opened?.dispose();
    };
  }, [videoUrl, durationMs]);

  useEffect(() => {
    let gone = false;
    void visionFeatures(visionEndpoint).then((has) => {
      if (gone) return;
      setDepth(has.depth);
      setCanFind(has.deviceFinder);
      setCanAsk(has.lookAssistant);
    });
    return () => {
      gone = true;
    };
  }, [visionEndpoint]);

  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  const paint = useCallback((image: ImageData) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== image.width || canvas.height !== image.height) {
      canvas.width = image.width;
      canvas.height = image.height;
    }
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  }, []);

  // Seeks finish out of order while scrubbing, so they run one at a time and only the newest is drawn.
  const seekQueue = useRef<Promise<void>>(Promise.resolve());
  const wanted = useRef(0);
  useEffect(() => {
    if (!source || busy || previewing || result) return;
    if (photo) {
      paint(photo.pixels);
      return;
    }
    const ticket = (wanted.current += 1);
    seekQueue.current = seekQueue.current
      .then(async () => {
        if (ticket !== wanted.current) return;
        await source.seek(frame);
        if (ticket === wanted.current) paint(source.fullImage());
      })
      .catch(() => undefined);
  }, [source, frame, photo, busy, previewing, result, paint]);

  const quad: Quad | null = source
    ? (marks.get(frame) ?? track?.[frame]?.quad ?? centeredQuad(source.width, source.height))
    : null;

  const setMark = (next: Quad) => {
    setMarks((old) => new Map(old).set(frame, next));
    setTrack(null);
  };

  const deviceImage = (): Pixels => {
    if (photos.length === 0) return drawGenericPhone();
    if (photos.some((p) => !isConvexQuad(p.quad))) throw new Error("A photo's corners cross over. Drag them back into a box.");
    const size = textureSize(photos[0].quad);
    return mergePhotos(photos.map((p) => rectify(p.pixels, p.quad, size.width, size.height)));
  };

  const job = (src: FrameSource, using: SwapLook = look): SwapJob => ({
    source: src,
    marks,
    device: deviceImage(),
    look: using,
    endpoint: visionEndpoint,
    useDepth: depth === true,
  });

  const fail = (err: unknown) => {
    if (err instanceof SwapCancelled) return;
    setMessage(err instanceof Error ? err.message : "Something went wrong");
  };

  const find = async () => {
    if (!source) return;
    setMessage(null);
    setEditing(null);
    setPreviewing(false);
    setFinding(true);
    try {
      await seekQueue.current;
      await source.seek(frame);
      const found = await findDevice(source, visionEndpoint);
      if (found) setMark(found);
      else setMessage("Could not find the whole phone in this frame. Try one where all four corners show, or drag them yourself.");
    } catch (err) {
      fail(err);
    } finally {
      setFinding(false);
    }
  };

  const drawSwap = async (src: FrameSource, at: Quad, using: SwapLook) =>
    paint(await new SwapRenderer(job(src, using)).render(frame, at, track?.[frame - 1]?.quad ?? null));

  const askLook = async () => {
    const canvas = canvasRef.current;
    if (!source || !quad || !canvas) return;
    setMessage(null);
    setReason(null);
    setEditing(null);
    setPreviewing(true);
    setAsking(true);
    wanted.current += 1;
    try {
      await seekQueue.current;
      await source.seek(frame);
      // The model judges the finished swap, so it sees how the new device sits in the room.
      await drawSwap(source, quad, look);
      const found = await askForLook(canvas, wish, look, visionEndpoint);
      setLook(found.look);
      setReason(found.reason);
      await drawSwap(source, quad, found.look);
    } catch (err) {
      fail(err);
    } finally {
      setAsking(false);
    }
  };

  const preview = async () => {
    if (!source || !quad) return;
    setMessage(null);
    setPreviewing(true);
    wanted.current += 1;
    try {
      await seekQueue.current;
      await source.seek(frame);
      await drawSwap(source, quad, look);
    } catch (err) {
      setPreviewing(false);
      fail(err);
    }
  };

  const make = async () => {
    if (!source) return;
    const abort = new AbortController();
    abortRef.current = abort;
    setMessage(null);
    setPreviewing(false);
    setBusy({ label: "Following the device", ratio: 0 });
    wanted.current += 1;
    try {
      const work = job(source);
      await seekQueue.current;
      const path = track ?? (await trackDevice(source, marks, (p) => setBusy({ label: "Following the device", ratio: p.ratio }), abort.signal));
      setTrack(path);
      const weak = weakestSpot(path);
      const made = await exportSwap(
        work,
        path,
        preset,
        (p, image) => {
          paint(image);
          setBusy({ label: "Putting in the new device", ratio: p.ratio });
        },
        abort.signal,
      );
      setResult({ ...made, url: URL.createObjectURL(made.blob) });
      if (weak) {
        setMessage(
          `The device was hard to follow from ${source.timeOf(weak.start).toFixed(1)}s to ${source.timeOf(weak.end).toFixed(1)}s. If it slides there, go back, fix its corners at that point and make the video again.`,
        );
      }
    } catch (err) {
      fail(err);
    } finally {
      abortRef.current = null;
      setBusy(null);
    }
  };

  const addPhotos = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setMessage(null);
    try {
      const read = await Promise.all(files.slice(0, MAX_PHOTOS - photos.length).map(readPhoto));
      const added = read.map((pixels) => ({ id: crypto.randomUUID(), pixels, quad: centeredQuad(pixels.width, pixels.height) }));
      setPhotos((old) => [...old, ...added]);
      if (added[0]) setEditing(added[0].id);
      setPreviewing(false);
    } catch {
      setMessage("Could not read that photo. Try a JPEG or PNG.");
    }
  };

  const rotate = () => {
    const turn = (q: Quad): Quad => [q[1], q[2], q[3], q[0]];
    if (photo) setPhotos((old) => old.map((p) => (p.id === photo.id ? { ...p, quad: turn(p.quad) } : p)));
    else if (quad) setMark(turn(quad));
  };

  // In one column the rail buttons sit below the picture they act on.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [editing, finding, asking]);

  const width = photo?.pixels.width ?? source?.width ?? 16;
  const height = photo?.pixels.height ?? source?.height ?? 9;
  const locked = Boolean(busy) || finding || asking;
  const firstMark = marks.values().next().value;
  // Perspective alone changes proportions, so only a clear mismatch is worth a warning.
  const stretched = photos[0] && firstMark ? stretchBetween(photos[0].quad, firstMark) > 1.6 : false;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[320px_minmax(0,1fr)] stack:grid-cols-[minmax(0,1fr)] stack:content-start">
      <aside className="min-h-0 space-y-3 overflow-y-auto border-r bg-rail p-3 stack:order-2 stack:border-t stack:border-r-0 stack:sm:columns-2 stack:sm:gap-3">
        <Button variant="ghost" size="sm" className="stack:hidden" onClick={onClose}>
          <ArrowLeft />
          Back to take
        </Button>

        <RailSection title="1. New device" icon={ImageIcon}>
          <Hint>
            Add straight-on photos of its front and mark the corners in each. Two or more, taken from
            slightly different spots, remove glare. Without a photo a generic phone is used.
          </Hint>
          {photos.length > 0 ? (
            <ul className="space-y-1.5">
              {photos.map((p, i) => (
                <li key={p.id} className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant={editing === p.id ? "default" : "secondary"}
                    className="flex-1 justify-start"
                    disabled={locked}
                    onClick={() => {
                      setPreviewing(false);
                      setEditing(p.id);
                    }}
                  >
                    Photo {i + 1} corners
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove photo ${i + 1}`}
                    disabled={locked}
                    onClick={() => {
                      setPhotos((old) => old.filter((x) => x.id !== p.id));
                      if (editing === p.id) setEditing(null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <Button variant="secondary" size="sm" className="w-full" disabled={locked || photos.length >= MAX_PHOTOS} onClick={() => fileRef.current?.click()}>
            <ImagePlus />
            Add device photos
          </Button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e)} />
        </RailSection>

        <RailSection title="2. Old device in the video" icon={Smartphone}>
          <Hint>
            Pick a frame where the whole device shows and drag the corners onto its outer edges. “Top
            left” means the device’s own top left. Mark more frames if it turns a lot.
          </Hint>
          <Button
            variant={photo ? "default" : "secondary"}
            size="sm"
            className="w-full"
            disabled={locked || !source}
            onClick={() => {
              setEditing(null);
              setPreviewing(false);
            }}
          >
            Mark corners in the video
          </Button>
          {canFind ? (
            <Button variant="secondary" size="sm" className="w-full" disabled={locked || !source} onClick={() => void find()}>
              <ScanSearch />
              {finding ? "Finding the phone…" : "Find corners for me"}
            </Button>
          ) : null}
          {[...marks.keys()].sort((a, b) => a - b).map((k) => (
            <div key={k} className="flex items-center justify-between text-xs">
              <button
                type="button"
                className="underline-offset-2 hover:underline pointer-coarse:min-h-11"
                disabled={locked}
                onClick={() => {
                  setEditing(null);
                  setPreviewing(false);
                  setFrame(k);
                }}
              >
                Marked at {source?.timeOf(k).toFixed(2)}s
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Remove this mark"
                disabled={locked}
                onClick={() => {
                  setMarks((old) => {
                    const next = new Map(old);
                    next.delete(k);
                    return next;
                  });
                  setTrack(null);
                }}
              >
                <X />
              </Button>
            </div>
          ))}
        </RailSection>

        <RailSection title="3. Match the room" icon={SlidersHorizontal}>
          {LOOK_FIELDS.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <Label className="text-xs">{f.label}</Label>
                <span className="font-mono">{Math.round(look[f.key] * 100)}%</span>
              </div>
              <Slider
                aria-label={f.label}
                min={f.min}
                max={f.max}
                step={f.step}
                value={[look[f.key]]}
                disabled={locked}
                onValueChange={([v]) => setLook((old) => ({ ...old, [f.key]: v }))}
              />
            </div>
          ))}
          <Hint>Light, grain, blur and motion blur are measured from the video.</Hint>
          {canAsk ? (
            <div className="space-y-2 border-t pt-3">
              <Label htmlFor="look-wish" className="text-xs">
                Describe the look
              </Label>
              <Input
                id="look-wish"
                className="h-8"
                maxLength={400}
                placeholder="Warm evening light, softer reflections"
                value={wish}
                disabled={locked}
                onChange={(e) => setWish(e.target.value)}
              />
              <Button variant="secondary" size="sm" className="w-full" disabled={locked || !source || marks.size === 0} onClick={() => void askLook()}>
                <Sparkles />
                {asking ? "Looking at the frame…" : "Send this frame to AI"}
              </Button>
              {reason ? (
                <p role="status" className="text-xs">
                  {reason}
                </p>
              ) : null}
              <p className="text-xs text-danger">
                Each press sends this one picture and your words to Nebius.
              </p>
            </div>
          ) : null}
        </RailSection>

        <RailSection title="4. File" icon={Download}>
          <OptionSelect label="Format" value={preset} options={exportOptions()} disabled={locked} onChange={setPreset} />
        </RailSection>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 max-sm:p-3 short:gap-2 short:p-2">
        {/* In one column the rail, and its Back button, sit below the picture. */}
        <Button variant="ghost" size="sm" className="hidden self-start stack:inline-flex" onClick={onClose}>
          <ArrowLeft />
          Back to take
        </Button>
        {depth === false ? (
          <p role="status" className="rounded-md border border-danger/40 px-3 py-2 text-xs">
            Hand layering is off, so the new device will cover any fingers in front of it. In{" "}
            <code>vision/</code> run <code>python download_model.py --depth</code>, start the service,
            then reopen this screen.
          </p>
        ) : null}
        {isRemoteVisionUrl(visionEndpoint) ? (
          <p className="text-xs text-danger">Your Vision crop URL is remote — frames leave this machine.</p>
        ) : null}
        {stretched && !busy && !result ? (
          <p role="status" className="rounded-md border px-3 py-2 text-xs">
            The new device has a very different shape from the old one, so it will look stretched. Use a
            photo of a similar shape, or press Turn corners if the photo is sideways.
          </p>
        ) : null}
        {message ? (
          <p role="alert" className="rounded-md border px-3 py-2 text-xs">
            {message}
          </p>
        ) : null}

        <div className="grid shrink-0 grow place-items-center rounded-lg bg-black p-6 max-sm:px-3 short:p-3">
          {result ? (
            <video src={result.url} controls loop autoPlay muted playsInline className="max-h-[68dvh] max-w-full" />
          ) : (
            <div className="relative" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, calc(68dvh * ${width / height}))` }}>
              <canvas ref={canvasRef} className="size-full" aria-label="Frame" />
              {!locked && !previewing && source && (photo || quad) ? (
                <QuadEditor
                  width={width}
                  height={height}
                  quad={photo ? photo.quad : quad!}
                  onChange={(next) =>
                    photo
                      ? setPhotos((old) => old.map((p) => (p.id === photo.id ? { ...p, quad: next } : p)))
                      : setMark(next)
                  }
                />
              ) : null}
            </div>
          )}
        </div>

        {source && !photo && !result && !busy ? (
          <div className="flex items-center gap-3">
            <Slider
              aria-label="Frame"
              min={0}
              max={Math.max(1, source.count - 1)}
              step={1}
              value={[frame]}
              disabled={finding}
              onValueChange={([v]) => {
                setPreviewing(false);
                setFrame(Math.min(v, source.count - 1));
              }}
            />
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {source.timeOf(frame).toFixed(2)}s / {source.timeOf(source.count).toFixed(2)}s
            </span>
          </div>
        ) : null}
        {durationMs > MAX_SWAP_SECONDS * 1000 + 500 ? (
          <Hint>Only the first {formatDuration(MAX_SWAP_SECONDS * 1000)} is used.</Hint>
        ) : null}

        {/* Above the picture: a corner dragged outside the frame must not cover the buttons. */}
        <div className="relative z-10 flex min-h-10 flex-wrap items-center justify-center gap-3">
          {busy ? (
            <>
              <div className="w-64 space-y-1.5">
                <Progress value={busy.ratio * 100} aria-label={busy.label} />
                <p className="text-center text-xs text-muted-foreground">
                  {busy.label} · {Math.round(busy.ratio * 100)}%
                </p>
              </div>
              <Button variant="secondary" onClick={() => abortRef.current?.abort()}>
                Cancel
              </Button>
            </>
          ) : result ? (
            <>
              <Button size="lg" onClick={() => downloadBlob(result.blob, `${name}-new-device.${result.extension}`)}>
                <Download />
                Download video
              </Button>
              <Button size="lg" variant="secondary" onClick={() => setResult(null)}>
                Adjust and redo
              </Button>
              <span className="text-xs text-muted-foreground">{result.note}</span>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={!source || locked} onClick={rotate}>
                <RotateCw />
                Turn corners
              </Button>
              <Button variant="secondary" disabled={!source || locked || depth === null} onClick={() => (previewing ? setPreviewing(false) : void preview())} hidden={Boolean(photo)}>
                <Eye />
                {previewing ? "Edit corners" : "Preview this frame"}
              </Button>
              <Button size="lg" disabled={!source || locked || marks.size === 0 || depth === null} onClick={() => void make()}>
                <Wand2 />
                Make video
              </Button>
              {marks.size === 0 ? <span className="text-xs text-muted-foreground">Mark the old device first</span> : null}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
