import type { Segment } from "./types";

/** Segments never get shorter than this, in seconds. */
export const MIN_SEGMENT = 0.1;
const EPS = 1e-6;

/** A segment with its place on the edited timeline: [at, end). */
export type Placed = Segment & { index: number; at: number; end: number };

export const newId = () => crypto.randomUUID().slice(0, 8);

export function place(segments: readonly Segment[]): Placed[] {
  let at = 0;
  return segments.map((s, index) => {
    const placed = { ...s, index, at, end: at + (s.out - s.in) };
    at = placed.end;
    return placed;
  });
}

export const totalDuration = (segments: readonly Segment[]) => segments.reduce((sum, s) => sum + (s.out - s.in), 0);

/** Pieces that follow each other in the recording as well, as one. After a split without a cut there is nothing to hear or see. */
export function joined(placed: readonly Placed[]): Placed[] {
  const out: Placed[] = [];
  for (const s of placed) {
    const last = out.at(-1);
    if (last?.clipId === s.clipId && Math.abs(s.in - last.out) < 1e-4) out[out.length - 1] = { ...last, out: s.out, end: s.end };
    else out.push(s);
  }
  return out;
}

/** The segment playing at `time`, with the clip time shown. Past the end gives the last moment; null when there is nothing. */
export function toSource(placed: readonly Placed[], time: number): { segment: Placed; clipTime: number } | null {
  if (!placed.length) return null;
  let lo = 0;
  let hi = placed.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (placed[mid]!.at <= time + EPS) lo = mid;
    else hi = mid - 1;
  }
  const segment = placed[lo]!;
  return { segment, clipTime: Math.min(Math.max(segment.in + (time - segment.at), segment.in), segment.out) };
}

/** Timeline time of a clip moment, or null when it was cut out. The first occurrence wins when a piece was copied. */
export function toTimeline(placed: readonly Placed[], clipId: string, clipTime: number): number | null {
  const s = placed.find((p) => p.clipId === clipId && clipTime >= p.in - EPS && clipTime < p.out - EPS);
  return s ? s.at + (clipTime - s.in) : null;
}

/** Splits the segment under `time` in two. Unchanged when a part would be too short. */
export function splitAt(segments: readonly Segment[], time: number): readonly Segment[] {
  const hit = toSource(place(segments), time);
  if (!hit) return segments;
  const { segment, clipTime } = hit;
  if (clipTime - segment.in < MIN_SEGMENT - EPS || segment.out - clipTime < MIN_SEGMENT - EPS) return segments;
  const source = segments[segment.index]!;
  return [...segments.slice(0, segment.index), { ...source, out: clipTime }, { ...source, id: newId(), in: clipTime }, ...segments.slice(segment.index + 1)];
}

/** The pieces that play during [from, to), with fresh ids. Slivers shorter than MIN_SEGMENT are left out. */
export function extractRange(segments: readonly Segment[], from: number, to: number): Segment[] {
  return place(segments).flatMap((p) => {
    const a = Math.max(p.at, from);
    const b = Math.min(p.end, to);
    return b - a >= MIN_SEGMENT - EPS ? [{ id: newId(), clipId: p.clipId, in: p.in + (a - p.at), out: p.in + (b - p.at) }] : [];
  });
}

/**
 * Cuts [from, to) out. Leftovers shorter than MIN_SEGMENT go too: they would flash by as a glitch.
 * Unchanged when nothing would be left.
 */
export function removeRange(segments: readonly Segment[], from: number, to: number): readonly Segment[] {
  if (to - from <= EPS) return segments;
  const kept = place(segments).flatMap((p) => {
    const { index: _index, at, end, ...source } = p;
    if (end <= from + EPS || at >= to - EPS) return [source];
    const parts: Segment[] = [];
    if (from - at >= MIN_SEGMENT - EPS) parts.push({ ...source, out: source.in + (from - at) });
    if (end - to >= MIN_SEGMENT - EPS) parts.push({ ...source, id: parts.length ? newId() : source.id, in: source.in + (to - at) });
    return parts;
  });
  return kept.length ? kept : segments;
}

/** Puts `pieces` in at `time`, splitting what is there. A border closer than MIN_SEGMENT is used as is. */
export function insertAt(segments: readonly Segment[], time: number, pieces: readonly Segment[]): readonly Segment[] {
  if (!pieces.length) return segments;
  const split = splitAt(segments, time);
  const placed = place(split);
  let index = placed.length;
  let best = Math.abs(totalDuration(split) - time);
  for (const p of placed) {
    if (Math.abs(p.at - time) < best - EPS) {
      best = Math.abs(p.at - time);
      index = p.index;
    }
  }
  return [...split.slice(0, index), ...pieces.map((p) => ({ ...p, id: newId() })), ...split.slice(index)];
}

/**
 * Drags one edge of a segment to `clipTime`. It stays inside the clip and never shows again what the segment
 * next to it already shows.
 */
export function trimSegment(segments: readonly Segment[], id: string, edge: "in" | "out", clipTime: number, clipDuration: number): readonly Segment[] {
  const index = segments.findIndex((s) => s.id === id);
  const s = segments[index];
  if (!s) return segments;
  const previous = segments[index - 1];
  const next = segments[index + 1];
  const min = previous?.clipId === s.clipId && previous.out <= s.in + EPS ? previous.out : 0;
  const max = next?.clipId === s.clipId && next.in >= s.out - EPS ? next.in : clipDuration;
  const trimmed =
    edge === "in"
      ? { ...s, in: Math.min(Math.max(clipTime, min), s.out - MIN_SEGMENT) }
      : { ...s, out: Math.max(Math.min(clipTime, max), s.in + MIN_SEGMENT) };
  if (trimmed.in === s.in && trimmed.out === s.out) return segments;
  return segments.map((x) => (x === s ? trimmed : x));
}

export function moveSegment(segments: readonly Segment[], id: string, toIndex: number): readonly Segment[] {
  const from = segments.findIndex((s) => s.id === id);
  if (from < 0 || from === toIndex) return segments;
  const rest = segments.filter((s) => s.id !== id);
  return [...rest.slice(0, toIndex), segments[from]!, ...rest.slice(toIndex)];
}

export function removeSegment(segments: readonly Segment[], id: string): readonly Segment[] {
  const rest = segments.filter((s) => s.id !== id);
  return rest.length ? rest : segments;
}

/** The nearest snap point within `tolerance`, else `time` itself. */
export function snap(time: number, points: readonly number[], tolerance: number): number {
  let best = time;
  let distance = tolerance;
  for (const p of points) {
    const d = Math.abs(p - time);
    if (d <= distance) {
      distance = d;
      best = p;
    }
  }
  return best;
}
