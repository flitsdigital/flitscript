import { ENDS_SENTENCE, timelineWords, type TimedWord } from "./blocks";
import { extractRange, insertAt, place, removeRange } from "./timeline";
import { same } from "./same";
import type { CaptionStyle, EditorDoc, Segment, VersionEdit, Word } from "./types";

// Every change in the editor is a pure function doc -> doc, so undo is just keeping old docs.

const edit = (doc: EditorDoc, patch: Partial<VersionEdit>): EditorDoc => ({ ...doc, edit: { ...doc.edit, ...patch } });
const without = <T,>(record: Record<string, T>, ids: readonly string[]) => Object.fromEntries(Object.entries(record).filter(([id]) => !ids.includes(id)));

export const setSegments = (doc: EditorDoc, segments: readonly Segment[]) => (segments === doc.edit.segments ? doc : edit(doc, { segments: [...segments] }));

export const hideWords = (doc: EditorDoc, ids: readonly string[]) => edit(doc, { hiddenWordIds: [...new Set([...doc.edit.hiddenWordIds, ...ids])] });
export const showWords = (doc: EditorDoc, ids: readonly string[]) => edit(doc, { hiddenWordIds: doc.edit.hiddenWordIds.filter((id) => !ids.includes(id)) });

/** Marks the words as accent, or removes it when all of them already are. */
export function toggleAccent(doc: EditorDoc, ids: readonly string[]): EditorDoc {
  const all = ids.every((id) => doc.edit.accentWordIds.includes(id));
  const rest = doc.edit.accentWordIds.filter((id) => !ids.includes(id));
  return edit(doc, { accentWordIds: all ? rest : [...rest, ...ids] });
}

export function setEmoji(doc: EditorDoc, id: string, emoji: string | null): EditorDoc {
  const rest = without(doc.edit.emojis, [id]);
  return edit(doc, { emojis: emoji ? { ...rest, [id]: emoji } : rest });
}

/** How a version looks: the style of the client with what this version changes about it. The position is apart, in `edit.position`. */
export const versionStyle = (base: CaptionStyle, { style }: VersionEdit): CaptionStyle => ({ ...base, ...style });

/** Makes this version look like `next`, keeping only what differs from the style of the client. */
export function setVersionStyle(doc: EditorDoc, base: CaptionStyle, { position, ...next }: CaptionStyle): EditorDoc {
  const style = Object.fromEntries(Object.entries(next).filter(([key, value]) => !same(value, base[key as keyof CaptionStyle])));
  return edit(doc, { style, position: same(position, base.position) ? null : position });
}

/**
 * The stretch of timeline to cut for a run of words. A short pause after them goes too, otherwise the pauses on both
 * sides add up to a hole.
 */
export function cutRange(all: readonly TimedWord[], from: number, to: number): { from: number; to: number } {
  const first = all[from]!;
  const last = all[to]!;
  const next = all[to + 1];
  return { from: first.start, to: next && next.segment.id === last.segment.id && next.start - last.end < 0.5 ? next.start : last.end };
}

/** Cuts words `from`..`to` (indexes in the scene's words) out of the picture and sound. */
export function cutWords(doc: EditorDoc, all: readonly TimedWord[], from: number, to: number): EditorDoc {
  const range = cutRange(all, from, to);
  return setSegments(doc, removeRange(doc.edit.segments, range.from, range.to));
}

export function copyWords(doc: EditorDoc, all: readonly TimedWord[], from: number, to: number): Segment[] {
  const range = cutRange(all, from, to);
  return extractRange(doc.edit.segments, range.from, range.to);
}

export const pasteAt = (doc: EditorDoc, time: number, pieces: readonly Segment[]) => setSegments(doc, insertAt(doc.edit.segments, time, pieces));

/**
 * Which words are hidden after the transcript changed. A hidden word that was split stays hidden as a whole; words that
 * were merged stay hidden only when all of them were, so nothing disappears that was on screen.
 */
export function carryHidden(hidden: string[], before: readonly Word[], after: readonly Word[]): string[] {
  if (!hidden.length || before === after) return hidden;
  const old = new Map(before.map((w) => [w.id, w]));
  const now = new Map(after.map((w) => [w.id, w]));
  const result = new Set(hidden);
  let origin: Word | undefined;
  for (const w of after) {
    if (old.has(w.id)) origin = old.get(w.id);
    else if (origin?.clipId === w.clipId && w.start < origin.end && result.has(origin.id)) result.add(w.id);
  }
  let kept: Word | undefined;
  for (const w of before) {
    if (now.has(w.id)) kept = now.get(w.id);
    else if (kept?.clipId === w.clipId && w.start < kept.end && !hidden.includes(w.id)) result.delete(kept.id);
  }
  return result.size === hidden.length && hidden.every((id) => result.has(id)) ? hidden : [...result];
}
function withWords(doc: EditorDoc, words: Word[]): EditorDoc {
  const hiddenWordIds = carryHidden(doc.edit.hiddenWordIds, doc.words, words);
  return { ...doc, words, edit: hiddenWordIds === doc.edit.hiddenWordIds ? doc.edit : { ...doc.edit, hiddenWordIds } };
}

/** Changes what the caption says. Several words get their share of the original time by length; empty text hides the word. */
export function setWordText(doc: EditorDoc, id: string, text: string): EditorDoc {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const word = doc.words.find((w) => w.id === id);
  if (!word) return doc;
  if (!parts.length) return hideWords(doc, [id]);
  if (parts.length === 1 && parts[0] === word.text) return doc;
  const total = parts.reduce((n, p) => n + p.length, 0);
  let at = word.start;
  const taken = new Set(doc.words.map((w) => w.id));
  const replacements = parts.map((part, i): Word => {
    const end = i === parts.length - 1 ? word.end : at + ((word.end - word.start) * part.length) / total;
    let newId = id;
    for (let n = i; taken.has(newId) && i > 0; n++) newId = `${id}.${n}`;
    taken.add(newId);
    const w: Word = { ...word, id: newId, text: part, start: at, end };
    at = end;
    return w;
  });
  return withWords(doc, doc.words.flatMap((w) => (w === word ? replacements : [w])));
}

/** Folds the words after the first into it: one caption word over the whole time. Not over a cut: words in between would end up inside it. */
export function mergeWords(doc: EditorDoc, ids: readonly string[], text?: string): EditorDoc {
  const words = doc.words.filter((w) => ids.includes(w.id));
  const first = words[0];
  const at = first ? doc.words.indexOf(first) : -1;
  if (words.length < 2 || !first || words.some((w, i) => w.clipId !== first.clipId || doc.words[at + i] !== w)) return doc;
  const gone = words.slice(1).map((w) => w.id);
  const merged: Word = { ...first, text: text ?? words.map((w) => w.text).join(""), end: words[words.length - 1]!.end, confidence: Math.min(...words.map((w) => w.confidence)) };
  if (text !== undefined) merged.correctedFrom = words.map((w) => w.text).join(" ");
  return withWords(doc, doc.words.flatMap((w) => (w === first ? [merged] : gone.includes(w.id) ? [] : [w])));
}

const bare = (text: string) => text.toLocaleLowerCase("nl").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
/** Keeps the punctuation around a word when its core is replaced: "boton," -> "Booton,". */
export function replaceCore(text: string, core: string): string {
  const [, before = "", , after = ""] = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(text) ?? [];
  return before + core + after;
}

/** Other words that say the same, ignoring case and punctuation. */
export const sameWords = (words: readonly Word[], text: string) => words.filter((w) => bare(w.text) === bare(text));

/** Corrects words to a glossary term; the editor underlines them, with what was heard on hover. */
export function correctWords(doc: EditorDoc, ids: readonly string[], term: string): EditorDoc {
  return {
    ...doc,
    words: doc.words.map((w) => {
      if (!ids.includes(w.id)) return w;
      const text = replaceCore(w.text, term);
      return text === w.text ? w : { ...w, text, correctedFrom: w.correctedFrom ?? w.text };
    }),
  };
}

export type Match = { from: number; to: number };
/** Runs of words that together contain `query`: "motor mee" finds two words, "moto" finds one. */
export function findMatches(words: readonly { text: string }[], query: string): Match[] {
  const needle = query.toLocaleLowerCase("nl").trim().replace(/\s+/g, " ");
  if (!needle) return [];
  const span = needle.split(" ").length;
  const matches: Match[] = [];
  for (let i = 0; i + span <= words.length; i++) {
    const run = words.slice(i, i + span).map((w) => w.text.toLocaleLowerCase("nl"));
    const joined = run.join(" ");
    const hit = joined.indexOf(needle);
    // With several words the match has to start in the first and end in the last.
    if (hit < 0 || (span > 1 && (hit > run[0]!.length || hit + needle.length <= joined.length - run[span - 1]!.length))) continue;
    matches.push({ from: i, to: i + span - 1 });
    i += span - 1;
  }
  return matches;
}

/** The same doc comes back when it can't be done. Replaces the found text itself, so "motor" -> "auto" turns "motoren," into "autoen," only when that is what was searched. */
export function replaceMatch(doc: EditorDoc, ids: readonly string[], query: string, replacement: string): EditorDoc {
  const words = ids.map((id) => doc.words.find((w) => w.id === id)).filter((w): w is Word => !!w);
  if (!words.length) return doc;
  const text = words.map((w) => w.text).join(" ");
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const next = text.replace(new RegExp(escaped, "giu"), () => replacement.trim());
  if (next === text) return doc;
  if (!next.trim()) return hideWords(doc, ids);
  const parts = next.split(/\s+/).filter(Boolean);
  if (parts.length === words.length) return words.reduce((d, w, i) => setWordText(d, w.id, parts[i]!), doc);
  const merged = words.length > 1 ? mergeWords(doc, ids) : doc;
  if (merged === doc && words.length > 1) return doc;
  return setWordText(merged, words[0]!.id, next);
}

/** Starts a new caption block at this word. */
export const splitBlock = (doc: EditorDoc, wordId: string, blockFirstId: string): EditorDoc =>
  edit(doc, { breaks: { ...doc.edit.breaks, [wordId]: "split" }, blockTiming: without(doc.edit.blockTiming, [blockFirstId, wordId]) });

/** Joins the block that starts with `firstId` to the one before it. */
export const joinBlock = (doc: EditorDoc, firstId: string, previousFirstId: string): EditorDoc =>
  edit(doc, { breaks: { ...doc.edit.breaks, [firstId]: "join" }, blockTiming: without(doc.edit.blockTiming, [firstId, previousFirstId]) });

/** `start` and `end` in clip seconds. Belongs to this run of words only; with other limits per caption it no longer fits. */
export const setBlockTiming = (doc: EditorDoc, firstId: string, last: string, start: number, end: number): EditorDoc =>
  edit(doc, { blockTiming: { ...doc.edit.blockTiming, [firstId]: { start, end, last } } });

/** Moves a word's edges, in clip seconds, between its neighbours. Shared by all versions of the video. */
export function setWordTiming(doc: EditorDoc, id: string, start: number, end: number): EditorDoc {
  const index = doc.words.findIndex((w) => w.id === id);
  const word = doc.words[index];
  if (!word) return doc;
  const before = doc.words[index - 1];
  const after = doc.words[index + 1];
  const min = before?.clipId === word.clipId ? before.start + 0.02 : 0;
  const max = after?.clipId === word.clipId ? after.end - 0.02 : Infinity;
  const s = Math.max(min, Math.min(start, end - 0.02));
  const e = Math.min(max, Math.max(end, s + 0.02));
  return {
    ...doc,
    words: doc.words.map((w, i) => {
      if (i === index) return { ...w, start: s, end: e };
      // Neighbours give way, so words never overlap.
      if (w === before && before.clipId === word.clipId && w.end > s) return { ...w, end: s };
      if (w === after && after.clipId === word.clipId && w.start < e) return { ...w, start: e };
      return w;
    }),
  };
}

/** Words per paragraph of the script: a new one after a sentence with a real pause, or when it gets long. */
export function paragraphs(words: readonly TimedWord[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let from = 0;
  words.forEach((w, i) => {
    const next = words[i + 1];
    const length = i - from + 1;
    const ends = ENDS_SENTENCE.test(w.text);
    if (!next || (ends && (next.start - w.end > 0.7 || length >= 45)) || length >= 120 || next.segment.clipId !== w.segment.clipId) {
      out.push({ from, to: i });
      from = i + 1;
    }
  });
  return out;
}

/** The words of a doc as they play. */
export const wordsOf = (doc: EditorDoc) => timelineWords(doc.words, place(doc.edit.segments));

/** All text of a video, for searching. */
export const searchText = (words: readonly Word[]) => words.map((w) => w.text).join(" ");


export type Refinement = { corrections: { wordId: string; text: string }[]; merges: { wordIds: string[]; text: string }[] };
/** Applies the spelling check to a fresh transcript: text only, times stay what speech recognition heard. */
export function applyRefinement(words: readonly Word[], { corrections, merges }: Refinement): Word[] {
  const fixes = new Map(corrections.map((c) => [c.wordId, c.text]));
  const mergeOf = new Map(merges.map((m) => [m.wordIds[0], m]));
  const gone = new Set(merges.flatMap((m) => m.wordIds.slice(1)));
  return words.flatMap((w): Word[] => {
    if (gone.has(w.id)) return [];
    const merge = mergeOf.get(w.id);
    if (merge) {
      const parts = words.filter((x) => merge.wordIds.includes(x.id));
      return [{ ...w, text: merge.text, end: parts[parts.length - 1]!.end, correctedFrom: parts.map((p) => p.text).join(" ") }];
    }
    const text = fixes.get(w.id);
    return [text && text !== w.text ? { ...w, text, correctedFrom: w.text } : w];
  });
}

/** Writes a term over a run of words: "bo ton" -> "Booton". Same number of words keeps every word's own time. */
export function correctRun(doc: EditorDoc, ids: readonly string[], term: string): EditorDoc {
  const parts = term.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return doc;
  if (parts.length === ids.length) return ids.reduce((d, id, i) => correctWords(d, [id], parts[i]!), doc);
  const words = doc.words.filter((w) => ids.includes(w.id));
  const last = words[words.length - 1];
  const heard = words.map((w) => w.text).join(" ");
  const text = replaceCore(last?.text ?? "", parts.join(" "));
  const merged = mergeWords(doc, ids, text);
  if (merged === doc && ids.length > 1) return doc; // words from two recordings or around a cut can't become one
  const split = setWordText(merged, ids[0]!, text);
  const known = new Set(doc.words.map((w) => w.id));
  return { ...split, words: split.words.map((w) => (w.id === ids[0] || !known.has(w.id) ? { ...w, correctedFrom: heard } : w)) };
}

/**
 * Lines a word up with the sound again: both edges move to the nearest place, at most a quarter second away, where
 * the voice starts or stops. `peaks` is the loudness of the clip (0..100).
 */
export function alignWord(doc: EditorDoc, id: string, peaks: readonly number[], perSecond: number): EditorDoc {
  const word = doc.words.find((w) => w.id === id);
  if (!word || !peaks.length) return doc;
  const reach = Math.round(perSecond * 0.25);
  const at = (i: number) => peaks[i] ?? 0;
  const around = (time: number, rising: boolean) => {
    const center = Math.round(time * perSecond);
    let best = center;
    let score = 0;
    for (let i = center - reach; i <= center + reach; i++) {
      // The step in loudness over a few buckets, a little less for every bucket further away.
      const step = (at(i) + at(i + 1) - at(i - 1) - at(i - 2)) * (rising ? 1 : -1);
      const value = step * (1 - (0.6 * Math.abs(i - center)) / reach);
      if (value > score) [best, score] = [i, value];
    }
    return score > 12 ? best / perSecond : time;
  };
  const start = around(word.start, true);
  const end = around(word.end, false);
  return end - start < 0.04 ? doc : setWordTiming(doc, id, start, end);
}
