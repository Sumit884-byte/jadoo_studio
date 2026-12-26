/** Smallest MP4 writer for one H.264 track. The index sits before the picture data, so it plays while loading. */

export interface Mp4Sample {
  data: Uint8Array;
  /** Which frame this is in viewing order. Encoders may hand frames over out of order. */
  frame: number;
  key: boolean;
}

export interface Mp4Options {
  width: number;
  height: number;
  fps: number;
  /** avcC record from the encoder. */
  description: Uint8Array;
  colorSpace?: VideoColorSpaceInit | null;
}

const TICKS = 1000;
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFERS: Record<string, number> = { bt709: 1, smpte170m: 6, "iec61966-2-1": 13 };
const MATRICES: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function u32(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint32(i * 4, v >>> 0));
  return out;
}

function u16(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint16(i * 2, v & 0xffff));
  return out;
}

const text = (value: string) => new TextEncoder().encode(value);

function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const data = concatBytes(body);
  return concatBytes([u32(data.length + 8), text(type), data]);
}

/** A box that starts with a version byte and 24 flag bits. */
const full = (type: string, flags: number, ...body: Uint8Array[]) => box(type, u32(flags), ...body);

const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

function runs(values: number[]): Uint8Array {
  const out: number[] = [];
  for (const v of values) {
    if (out.length > 0 && out[out.length - 1] === v) out[out.length - 2] += 1;
    else out.push(1, v);
  }
  return concatBytes([u32(out.length / 2), u32(...out)]);
}

function colorBox(space?: VideoColorSpaceInit | null): Uint8Array {
  const p = PRIMARIES[space?.primaries ?? ""];
  const t = TRANSFERS[space?.transfer ?? ""];
  const m = MATRICES[space?.matrix ?? ""];
  if (p === undefined || t === undefined || m === undefined) return new Uint8Array(0);
  return box("colr", text("nclx"), u16(p, t, m), Uint8Array.of(space?.fullRange ? 0x80 : 0));
}

export function muxMp4(samples: Mp4Sample[], opts: Mp4Options): Uint8Array {
  const { width, height } = opts;
  const scale = Math.round(opts.fps * TICKS);
  const total = samples.length * TICKS;
  const movieMs = Math.round((total * 1000) / scale);
  // Reordered frames are shown later than they are read. Shift them all, then let the edit list undo it.
  const delay = Math.max(0, ...samples.map((s, i) => i - s.frame));
  const offsets = samples.map((s, i) => (s.frame - i + delay) * TICKS);
  const reordered = offsets.some((o) => o !== 0);

  const avc1 = box(
    "avc1",
    u32(0),
    u16(0, 1),
    u32(0, 0, 0, 0),
    u16(width, height),
    u32(0x480000, 0x480000, 0),
    u16(1),
    new Uint8Array(32),
    u16(24, 0xffff),
    box("avcC", opts.description),
    colorBox(opts.colorSpace),
  );
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const build = (dataAt: number) => {
    const stbl = box(
      "stbl",
      full("stsd", 0, u32(1), avc1),
      full("stts", 0, runs(samples.map(() => TICKS))),
      ...(reordered ? [full("ctts", 0, runs(offsets))] : []),
      full("stss", 0, u32(keys.length, ...keys)),
      full("stsc", 0, u32(1, 1, samples.length, 1)),
      full("stsz", 0, u32(0, samples.length, ...samples.map((s) => s.data.length))),
      full("stco", 0, u32(1, dataAt)),
    );
    const minf = box(
      "minf",
      full("vmhd", 1, u16(0, 0, 0, 0)),
      box("dinf", full("dref", 0, u32(1), full("url ", 1))),
      stbl,
    );
    const mdia = box(
      "mdia",
      full("mdhd", 0, u32(0, 0, scale, total), u16(0x55c4, 0)),
      full("hdlr", 0, u32(0), text("vide"), u32(0, 0, 0), text("Conjure\0")),
      minf,
    );
    const trak = box(
      "trak",
      full("tkhd", 3, u32(0, 0, 1, 0, movieMs, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      ...(delay > 0 ? [box("edts", full("elst", 0, u32(1, movieMs, delay * TICKS, 0x10000)))] : []),
      mdia,
    );
    const mvhd = full("mvhd", 0, u32(0, 0, 1000, movieMs, 0x10000), u16(0x0100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(2));
    return box("moov", mvhd, trak);
  };
  const ftyp = box("ftyp", text("isom"), u32(0x200), text("isomiso2avc1mp41"));
  const head = ftyp.length + build(0).length + 8;
  return concatBytes([ftyp, build(head), box("mdat", ...samples.map((s) => s.data))]);
}
