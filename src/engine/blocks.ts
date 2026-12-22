import type { Placed } from "./timeline";
import type { CaptionStyle, VersionEdit, Word } from "./types";

const PAUSE = 0.25;
/** How long a block stays up after its last word when nothing follows straight away. */
const LINGER = 0.5;
export const MIN_BLOCK = 0.1;
const ENDS_CLAUSE = /[.!?,;:…]["'”’)]*$/;
export const ENDS_SENTENCE = /[.!?…]["'”’)]*$/;

/** A word where it plays on the edited timeline. A copied piece gives the same word twice, so `key` identifies the occurrence. */
export type TimedWord = { key: string; id: string; text: string; start: number; end: number; segment: Placed; word: Word };

export type BlockWord = { key: string; id: string; text: string; start: number; end: number; accent: boolean; emoji: string | null };
export type Block = { key: string; words: BlockWord[]; start: number; end: number };

const byClip = (words: readonly Word[]) => {
  const map = new Map<string, Word[]>();
  for (const w of words) {
    const list = map.get(w.clipId);
    if (list) list.push(w);
    else map.set(w.clipId, [w]);
  }
  return map;
};

/** Every word that plays, in play order. A word belongs to the segment that holds its middle, so a cut never shows it twice or half. */
export function timelineWords(words: readonly Word[], placed: readonly Placed[]): TimedWord[] {
  const clips = byClip(words);
  return placed.flatMap((segment) =>
    (clips.get(segment.clipId) ?? []).flatMap((word) => {
      const middle = (word.start + word.end) / 2;
      if (middle < segment.in || middle >= segment.out) return [];
      const shift = segment.at - segment.in;
      return [
        {
          key: `${segment.id}:${word.id}`,
          id: word.id,
          text: word.text,
          start: Math.max(word.start, segment.in) + shift,
          end: Math.min(word.end, segment.out) + shift,
          segment,
          word,
        },
      ];
    }),
  );
}

/** Greedy line packing by character count; a word longer than a line gets a line of its own. */
export function countLines(texts: readonly string[], maxChars: number): number {
  let lines = 0;
  let length = Infinity;
  for (const text of texts) {
    if (length + 1 + text.length <= maxChars) length += 1 + text.length;
    else {
      lines++;
      length = text.length;
    }
  }
  return lines;
}

const isOrphan = (chunk: readonly TimedWord[]) => chunk.length === 1 && chunk[0]!.text.replace(/[^\p{L}\p{N}]/gu, "").length <= 1;

/** Cuts visible words into chunks: on punctuation, pauses and the style's limits, with the editor's own borders on top. */
export function chunkWords(words: readonly TimedWord[], layout: CaptionStyle["layout"], breaks: VersionEdit["breaks"]): TimedWord[][] {
  const chunks: TimedWord[][] = [];
  let current: TimedWord[] = [];
  for (const word of words) {
    const prev = current[current.length - 1];
    const forced = breaks[word.id];
    const automatic =
      prev &&
      (word.word.clipId !== prev.word.clipId ||
        current.length >= layout.maxWords ||
        ENDS_CLAUSE.test(prev.text) ||
        (layout.breakOnPause && word.start - prev.end > PAUSE) ||
        countLines([...current, word].map((w) => w.text), layout.maxChars) > layout.maxLines);
    if (prev && (forced === "split" || (automatic && forced !== "join"))) {
      chunks.push(current);
      current = [];
    }
    current.push(word);
  }
  if (current.length) chunks.push(current);

  // A lone one-letter word reads as a glitch; fold it into a neighbour even if that exceeds the limits by one word.
  // Into the next block only when it leads into it: after a clause end or a pause it belongs to what came before.
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    const next = chunks[i + 1];
    if (chunks.length < 2 || !isOrphan(chunk) || breaks[chunk[0]!.id] === "split" || (next && breaks[next[0]!.id] === "split")) continue;
    const word = chunk[0]!;
    if (!next || (i > 0 && (ENDS_CLAUSE.test(word.text) || next[0]!.start - word.end > PAUSE))) chunks[i - 1]!.push(word);
    else next.unshift(word);
    chunks.splice(i, 1);
    i--;
  }
  return chunks;
}

/** Where the recording that plays in `segment` stops: cuts within it don't count, the end or another recording does. */
function recordingEnd(segment: Placed, placed: readonly Placed[]): number {
  let i = segment.index;
  while (placed[i + 1]?.clipId === segment.clipId) i++;
  return placed[i]!.end;
}

/** The caption blocks of a version, on the edited timeline. They never overlap and stay within their own recording, unless dragged further. */
export function buildBlocks(words: readonly TimedWord[], edit: Pick<VersionEdit, "hiddenWordIds" | "accentWordIds" | "emojis" | "breaks" | "blockTiming">, layout: CaptionStyle["layout"], placed: readonly Placed[]): Block[] {
  const duration = placed.at(-1)?.end ?? 0;
  const hidden = new Set(edit.hiddenWordIds);
  const accents = new Set(edit.accentWordIds);
  const chunks = chunkWords(words.filter((w) => !hidden.has(w.id)), layout, edit.breaks);

  const wanted = chunks.map((chunk, i) => {
    const first = chunk[0]!;
    const last = chunk[chunk.length - 1]!;
    const timing = edit.blockTiming[first.id];
    const own = timing && (!timing.last || timing.last === last.id) ? timing : null;
    const shift = first.segment.at - first.segment.in;
    const natural = { start: first.start, end: Math.min(last.end + LINGER, recordingEnd(last.segment, placed), chunks[i + 1]?.[0]!.start ?? Infinity) };
    return own ? { start: own.start + shift, end: own.end + shift, natural, moved: true } : { ...natural, natural, moved: false };
  });

  const blocks: Block[] = [];
  chunks.forEach((chunk, i) => {
    const t = wanted[i]!;
    const start = Math.max(0, t.start, blocks[blocks.length - 1]?.end ?? 0);
    const end = Math.min(t.end, duration, wanted[i + 1]?.start ?? Infinity);
    if (end - start < 1e-3) return; // squeezed out completely by its neighbours
    // Dragged edges take the words along, so word-by-word looks keep running over the whole block.
    const scale = t.moved ? (t.end - t.start) / Math.max(t.natural.end - t.natural.start, 1e-6) : 1;
    const map = (x: number) => Math.min(Math.max(t.moved ? t.start + (x - t.natural.start) * scale : x, start), end);
    blocks.push({
      key: chunk[0]!.key,
      start,
      end,
      words: chunk.map((w) => ({ key: w.key, id: w.id, text: w.text, start: map(w.start), end: map(w.end), accent: accents.has(w.id), emoji: edit.emojis[w.id] ?? null })),
    });
  });
  return blocks;
}

/** Index of the item whose [start, end) contains `time`, or -1. Items must be sorted by start and not overlap. */
export function activeIndex(items: readonly { start: number; end: number }[], time: number): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = items[mid]!;
    if (time < item.start) hi = mid - 1;
    else if (time >= item.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}
