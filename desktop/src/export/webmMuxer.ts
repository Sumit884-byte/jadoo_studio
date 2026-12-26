/** Smallest WebM writer that plays and seeks: one video track, one cluster per keyframe, cues. */

export interface EncodedFrame {
  data: Uint8Array;
  timeMs: number;
  key: boolean;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function idBytes(id: number): Uint8Array {
  const out: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 255);
  return Uint8Array.from(out);
}

/** Always eight bytes, so an element's size never depends on its content. */
function sizeBytes(size: number): Uint8Array {
  const out = new Uint8Array(8);
  out[0] = 1;
  for (let i = 7, v = size; i > 0; i -= 1, v = Math.floor(v / 256)) out[i] = v % 256;
  return out;
}

function el(id: number, ...body: Uint8Array[]): Uint8Array {
  const data = concat(body);
  return concat([idBytes(id), sizeBytes(data.length), data]);
}

function uint(id: number, value: number, bytes = 8): Uint8Array {
  const out = new Uint8Array(bytes);
  for (let i = bytes - 1, v = value; i >= 0; i -= 1, v = Math.floor(v / 256)) out[i] = v % 256;
  return el(id, out);
}

function float(id: number, value: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return el(id, out);
}

const text = (id: number, value: string) => el(id, new TextEncoder().encode(value));

export function muxWebm(
  frames: EncodedFrame[],
  opts: { width: number; height: number; codec: "V_VP9" | "V_VP8"; durationMs: number },
): Uint8Array {
  const header = el(
    0x1a45dfa3,
    uint(0x4286, 1, 1),
    uint(0x42f7, 1, 1),
    uint(0x42f2, 4, 1),
    uint(0x42f3, 8, 1),
    text(0x4282, "webm"),
    uint(0x4287, 4, 1),
    uint(0x4285, 2, 1),
  );
  const info = el(0x1549a966, uint(0x2ad7b1, 1_000_000), float(0x4489, opts.durationMs), text(0x4d80, "Conjure"), text(0x5741, "Conjure"));
  const tracks = el(
    0x1654ae6b,
    el(
      0xae,
      uint(0xd7, 1, 1),
      uint(0x73c5, 1),
      uint(0x9c, 0, 1),
      uint(0x83, 1, 1),
      text(0x86, opts.codec),
      el(0xe0, uint(0xb0, opts.width, 2), uint(0xba, opts.height, 2)),
    ),
  );
  const clusters: Uint8Array[] = [];
  const cues: Uint8Array[] = [];
  let at = info.length + tracks.length;
  for (let i = 0; i < frames.length; ) {
    const start = Math.round(frames[i].timeMs);
    const blocks: Uint8Array[] = [uint(0xe7, start)];
    const first = i;
    // Block times are signed 16-bit offsets from the cluster.
    while (i < frames.length && (i === first || (!frames[i].key && frames[i].timeMs - start < 30_000))) {
      const rel = Math.round(frames[i].timeMs) - start;
      blocks.push(el(0xa3, Uint8Array.from([0x81, (rel >> 8) & 255, rel & 255, frames[i].key ? 0x80 : 0]), frames[i].data));
      i += 1;
    }
    const cluster = el(0x1f43b675, ...blocks);
    if (frames[first].key) cues.push(el(0xbb, uint(0xb3, start), el(0xb7, uint(0xf7, 1, 1), uint(0xf1, at))));
    clusters.push(cluster);
    at += cluster.length;
  }
  return concat([header, el(0x18538067, info, tracks, ...clusters, el(0x1c53bb6b, ...cues))]);
}
