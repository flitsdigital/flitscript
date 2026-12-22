import type { Placed } from "../engine/timeline";

/** Fade on both sides of a cut, so it doesn't click. Preview and export use the same. */
export const CUT_FADE = 0.005;

export type Decoded = { timestamp: number; sampleRate: number; frames: number; planes: readonly Float32Array[] };

/** Any number of channels to left and right; 5.1 by the usual downmix. */
export function toStereo(planes: readonly Float32Array[], i: number): [number, number] {
  const [l, r, c, , sl, sr] = planes;
  if (planes.length === 1) return [l![i]!, l![i]!];
  if (planes.length < 6) return [l![i]!, r![i]!];
  return [l![i]! + Math.SQRT1_2 * (c![i]! + sl![i]!), r![i]! + Math.SQRT1_2 * (c![i]! + sr![i]!)];
}

/**
 * Lays decoded sound on the edited timeline as one unbroken stereo stream: silence where a clip has none, a short fade
 * at both sides of every segment. `emit` gets blocks of one second, in order.
 */
export class Mixer {
  private left: Float32Array<ArrayBuffer>;
  private right: Float32Array<ArrayBuffer>;
  private blockStart = 0;
  private readonly total: number;
  /** Last frame of the previous piece, to interpolate across the seam. */
  private carry: [number, number] | null = null;

  constructor(
    readonly rate: number,
    duration: number,
    private readonly emit: (left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>, startFrame: number) => Promise<void>,
  ) {
    this.total = Math.round(duration * rate);
    this.left = new Float32Array(rate);
    this.right = new Float32Array(rate);
  }

  private async flushTo(frame: number) {
    while (frame >= this.blockStart + this.rate) await this.next(this.rate);
  }
  private async next(length: number) {
    await this.emit(this.left.slice(0, length), this.right.slice(0, length), this.blockStart);
    this.blockStart += length;
    this.left.fill(0);
    this.right.fill(0);
  }

  startSegment() {
    this.carry = null;
  }

  /** `piece.timestamp` is in clip time. Pieces of a segment come in order. */
  async add(segment: Pick<Placed, "at" | "end" | "in">, piece: Decoded) {
    const { rate } = this;
    const first = Math.round(segment.at * rate);
    const last = Math.min(Math.round(segment.end * rate), this.total);
    const same = piece.sampleRate === rate;
    // At the same rate everything moves by whole samples, so nothing is interpolated.
    const start = (piece.timestamp - segment.in) * rate + first;
    const shift = same ? Math.round(start) : start;
    const step = piece.sampleRate / rate;
    const from = Math.max(first, same ? shift : Math.ceil(this.carry ? shift - 1 / step : shift));
    const to = Math.min(last, Math.ceil(shift + piece.frames / step - (same ? 0 : 1 / step)));
    const fade = CUT_FADE * rate;
    for (let frame = from; frame < to; frame++) {
      if (frame < this.blockStart) continue;
      if (frame >= this.blockStart + rate) await this.flushTo(frame);
      const position = (frame - shift) * step;
      // -1 is the last frame of the previous piece. Rounding can put it a hair before that, where there is nothing.
      const index = Math.max(-1, Math.floor(position));
      const [l0, r0] = index < 0 ? this.carry! : toStereo(piece.planes, index);
      let l = l0;
      let r = r0;
      const part = position - index;
      if (!same && part > 1e-6 && index + 1 < piece.frames) {
        const [l1, r1] = toStereo(piece.planes, index + 1);
        l += (l1 - l0) * part;
        r += (r1 - r0) * part;
      }
      const gain = Math.min(1, (frame - first + 0.5) / fade, (last - frame - 0.5) / fade);
      this.left[frame - this.blockStart] = Math.max(-1, Math.min(1, l * gain));
      this.right[frame - this.blockStart] = Math.max(-1, Math.min(1, r * gain));
    }
    if (piece.frames > 0) this.carry = toStereo(piece.planes, piece.frames - 1);
  }

  async finish() {
    await this.flushTo(this.total);
    if (this.total > this.blockStart) await this.next(this.total - this.blockStart);
  }
}

/** The start time audio gets, so Mediabunny writes an edit list for `skipAudioStart` to fill in. */
export const EDIT_LIST_MARK = 0.001;

type Box = { type: string; start: number; body: number; end: number };
function boxes(view: DataView, from: number, to: number): Box[] {
  const list: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    const size = view.getUint32(at);
    if (size < 8) break;
    const type = String.fromCharCode(view.getUint8(at + 4), view.getUint8(at + 5), view.getUint8(at + 6), view.getUint8(at + 7));
    list.push({ type, start: at, body: at + 8, end: at + size });
    at += size;
  }
  return list;
}

/**
 * AAC starts with samples that only warm up the decoder (~44 ms). A player should skip them, which an MP4 says with an
 * edit list. Mediabunny can't write that one, so it is set here, in the finished `moov` box and without moving a byte.
 */
export function skipAudioStart(moov: Uint8Array, skipSeconds: number, soundSeconds: number): void {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const inside = (box: Box, type: string) => boxes(view, box.body, box.end).find((b) => b.type === type);
  const version0 = (box: Box) => {
    if (view.getUint8(box.body) !== 0) throw new Error("Onverwachte MP4-structuur.");
    return box;
  };
  const root = boxes(view, 0, view.byteLength).find((b) => b.type === "moov");
  if (!root) throw new Error("Onverwachte MP4-structuur.");
  const mvhd = version0(inside(root, "mvhd")!);
  const timescale = view.getUint32(mvhd.body + 12);

  let longest = 0;
  for (const trak of boxes(view, root.body, root.end).filter((b) => b.type === "trak")) {
    const tkhd = version0(inside(trak, "tkhd")!);
    const mdia = inside(trak, "mdia")!;
    const hdlr = inside(mdia, "hdlr")!;
    if (view.getUint32(hdlr.body + 8) === 0x736f756e /* soun */) {
      const edts = inside(trak, "edts");
      const elst = edts && inside(edts, "elst");
      if (!elst || view.getUint32(version0(elst).body + 4) !== 2) throw new Error("Onverwachte MP4-structuur.");
      const mediaScale = view.getUint32(version0(inside(mdia, "mdhd")!).body + 12);
      const duration = Math.round(soundSeconds * timescale);
      // Two entries become one; the room of the second turns into an empty box.
      view.setUint32(elst.start, 28);
      view.setUint32(elst.body + 4, 1);
      view.setUint32(elst.body + 8, duration);
      view.setInt32(elst.body + 12, Math.round(skipSeconds * mediaScale));
      view.setUint32(elst.body + 16, 0x00010000);
      view.setUint32(elst.start + 28, 12);
      view.setUint32(elst.start + 32, 0x66726565 /* free */);
      view.setUint32(elst.start + 36, 0);
      view.setUint32(tkhd.body + 20, duration);
    }
    longest = Math.max(longest, view.getUint32(tkhd.body + 20));
  }
  view.setUint32(mvhd.body + 16, longest);
}
