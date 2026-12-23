import { describe, expect, it } from "vitest";
import * as E from "./edits";
import { historyReducer, initHistory } from "./history";
import { exportName, resolutionsFor, toSrt, toVtt, videoBitrate } from "./output";
import { DEFAULT_STYLE } from "./presets";
import { buildScene } from "./scene";
import { totalDuration } from "./timeline";
import { emptyEdit, versionEditSchema, type EditorDoc } from "./types";

const doc = (text: string): EditorDoc => ({
  words: text.split(" ").map((t, i) => ({ id: `w${i}`, clipId: "c", text: t, start: i * 0.4, end: i * 0.4 + 0.3, confidence: 1 })),
  edit: emptyEdit([{ id: "s", clipId: "c", in: 0, out: 10 }]),
  format: "9:16",
  styleId: null,
  linkCuts: false,
});
const said = (d: EditorDoc) => E.wordsOf(d).map((w) => w.text).join(" ");

describe("style of one version", () => {
  const big = { ...DEFAULT_STYLE, font: { ...DEFAULT_STYLE.font, size: 0.1 } };
  it("keeps only what differs, so the rest follows the client", () => {
    const d = E.setVersionStyle(doc("hoi"), DEFAULT_STYLE, big);
    expect(d.edit.style).toEqual({ font: big.font });
    expect(d.edit.position).toBeNull();
    expect(E.versionStyle({ ...DEFAULT_STYLE, color: "#FF0000" }, d.edit)).toMatchObject({ color: "#FF0000", font: big.font });
    expect(versionEditSchema.parse(JSON.parse(JSON.stringify(d.edit)))).toEqual(d.edit);
  });
  it("is clean again when put back, and keeps the position apart", () => {
    const moved = E.setVersionStyle(doc("hoi"), DEFAULT_STYLE, { ...big, position: { x: 0.5, y: 0.2 } });
    expect(moved.edit.position).toEqual({ x: 0.5, y: 0.2 });
    expect(moved.edit.style).not.toHaveProperty("position");
    expect(E.setVersionStyle(moved, DEFAULT_STYLE, DEFAULT_STYLE).edit).toEqual(doc("hoi").edit);
  });
  it("loads a version from before this existed", () => {
    const { style: _, ...old } = doc("hoi").edit;
    expect(versionEditSchema.parse(old).style).toEqual({});
  });
});

describe("text", () => {
  it("hides without touching the video, and brings it back", () => {
    const d = doc("Eh nee ruim een miljoen");
    const hidden = E.hideWords(d, ["w0", "w1"]);
    expect(hidden.edit.segments).toBe(d.edit.segments);
    expect(E.showWords(hidden, ["w0", "w1"]).edit.hiddenWordIds).toEqual([]);
  });
  it("corrects a typo without changing time", () => {
    const d = E.setWordText(doc("dat leg ikk uit"), "w2", "ik");
    expect(d.words[2]).toMatchObject({ text: "ik", start: 0.8, end: 1.1 });
  });
  it("splits a word over its own time, also twice", () => {
    let d = E.setWordText(doc("truckvraag van vandaag"), "w0", "truck vraag");
    expect(d.words.slice(0, 2)).toMatchObject([{ text: "truck", start: 0 }, { text: "vraag", end: 0.3 }]);
    d = E.setWordText(d, "w0", "een truck");
    expect(new Set(d.words.map((w) => w.id)).size).toBe(5);
    expect(said(d)).toBe("een truck vraag van vandaag");
  });
  it("merges words", () => {
    const d = E.mergeWords(doc("Ad blue is"), ["w0", "w1"], "AdBlue");
    expect(d.words[0]).toMatchObject({ text: "AdBlue", start: 0, end: 0.7, correctedFrom: "Ad blue" });
    expect(d.words).toHaveLength(2);
  });
  it("corrects to a glossary term and keeps punctuation", () => {
    const d = doc("bij boton, en Boton.");
    const ids = E.sameWords(d.words, "Boton").map((w) => w.id);
    expect(ids).toEqual(["w1", "w3"]);
    const fixed = E.correctWords(d, ids, "Booton");
    expect(said(fixed)).toBe("bij Booton, en Booton.");
    expect(fixed.words[1]!.correctedFrom).toBe("boton,");
  });
  it("finds and replaces, also across words", () => {
    const d = doc("de motor mee, de motoren mee");
    expect(E.findMatches(d.words, "motor")).toEqual([{ from: 1, to: 1 }, { from: 4, to: 4 }]);
    expect(E.findMatches(d.words, "motor mee")).toEqual([{ from: 1, to: 2 }]);
    expect(E.findMatches(d.words, "e")).not.toEqual([]);
    expect(said(E.replaceMatch(d, ["w1", "w2"], "motor mee", "auto"))).toBe("de auto, de motoren mee");
    expect(said(E.replaceMatch(d, ["w1"], "motor", "$& (x)"))).toContain("$& (x)");
  });
});

describe("shared words", () => {
  it("hides several words when they are replaced by nothing, and leaves the text alone", () => {
    const d = doc("de motor mee is");
    const gone = E.replaceMatch(d, ["w1", "w2"], "motor mee", "");
    expect(gone.words).toBe(d.words);
    expect(gone.edit.hiddenWordIds).toEqual(["w1", "w2"]);
  });
  it("doesn't merge over a cut, where the words in between would vanish", () => {
    const d = doc("een twee drie vier");
    expect(E.mergeWords(d, ["w0", "w2"])).toBe(d);
    expect(E.replaceMatch(d, ["w0", "w2"], "een drie", "x")).toBe(d);
    expect(E.correctRun(d, ["w0", "w2"], "Eendrie")).toBe(d);
  });
  it("keeps a hidden word hidden when it is split", () => {
    const d = doc("truckvraag van vandaag");
    const split = E.setWordText(d, "w0", "truck vraag");
    expect(E.carryHidden(["w0"], d.words, split.words)).toEqual(["w0", "w0.1"]);
    const visible = ["w1"];
    expect(E.carryHidden(visible, d.words, split.words)).toBe(visible);
    expect(E.setWordText(E.hideWords(d, ["w0"]), "w0", "truck vraag").edit.hiddenWordIds).toHaveLength(2);
  });
  it("hides merged words only when all of them were", () => {
    const d = doc("Ad blue is");
    const { words } = E.mergeWords(d, ["w0", "w1"], "AdBlue");
    expect(E.carryHidden(["w0"], d.words, words)).toEqual([]);
    expect(E.carryHidden(["w0", "w1"], d.words, words)).toContain("w0");
    expect(E.carryHidden(["w1"], d.words, words)).not.toContain("w0");
  });
});

describe("cutting along with the text", () => {
  it("cuts the words and the pause after them", () => {
    const d = doc("een twee drie vier");
    const cut = E.cutWords(d, E.wordsOf(d), 1, 2);
    expect(said(cut)).toBe("een vier");
    expect(totalDuration(cut.edit.segments)).toBeCloseTo(10 - 0.8);
  });
  it("moves words with cut and paste", () => {
    const d = doc("een twee drie vier");
    const all = E.wordsOf(d);
    const pieces = E.copyWords(d, all, 0, 0);
    const cut = E.cutWords(d, all, 0, 0);
    const rest = E.wordsOf(cut);
    expect(said(E.pasteAt(cut, rest[1]!.start, pieces))).toBe("twee een drie vier");
  });
});

describe("timing", () => {
  it("keeps words in order and apart", () => {
    const d = E.setWordTiming(doc("een twee drie"), "w1", 0.1, 1.0);
    expect(d.words[0]!.end).toBeCloseTo(0.1);
    expect(d.words[2]!.start).toBeCloseTo(1.0);
    d.words.forEach((w) => expect(w.end).toBeGreaterThan(w.start));
  });
  it("splits and joins blocks", () => {
    const d = doc("een twee drie vier");
    const blocks = (x: EditorDoc) => buildScene({ ...x, style: DEFAULT_STYLE }).blocks.map((b) => b.words.length);
    expect(blocks(d)).toEqual([3, 1]);
    const split = E.splitBlock(d, "w1", "w0");
    expect(blocks(split)).toEqual([1, 3]);
    expect(blocks(E.joinBlock(split, "w1", "w0"))).toEqual([3, 1]);
    expect(blocks(E.joinBlock(d, "w3", "w0"))).toEqual([4]);
  });
});

it("undoes a drag in one step", () => {
  let h = initHistory(1);
  for (const n of [2, 3, 4]) h = historyReducer(h, { type: "change", next: () => n, gesture: "drag" });
  h = historyReducer(h, { type: "change", next: () => 9 });
  h = historyReducer(h, { type: "undo" });
  expect(h.present).toBe(4);
  h = historyReducer(h, { type: "undo" });
  expect(h.present).toBe(1);
  expect(historyReducer(h, { type: "redo" }).present).toBe(4);
});

describe("a term over several words", () => {
  it("corrects word by word when the counts match, with the punctuation", () => {
    const d = E.correctRun(doc("bij Boton moters, zeker"), ["w1", "w2"], "Booton Motors");
    expect(said(d)).toBe("bij Booton Motors, zeker");
    expect(d.words.map((w) => w.start)).toEqual(doc("a b c d").words.map((w) => w.start));
  });
  it("merges or splits when they don't, within the same time", () => {
    const merged = E.correctRun(doc("dit is ad blue."), ["w2", "w3"], "AdBlue");
    expect(said(merged)).toBe("dit is AdBlue.");
    expect(merged.words[2]).toMatchObject({ start: 0.8, correctedFrom: "ad blue." });
    expect(merged.words[2]!.end).toBeCloseTo(1.5);
    const split = E.correctRun(doc("de truckwash hier"), ["w1"], "Truck Wash");
    expect(said(split)).toBe("de Truck Wash hier");
    expect(split.words[1]!.start).toBeCloseTo(0.4);
    expect(split.words[2]!.end).toBeCloseTo(0.7);
  });
  it("changes nothing for an empty term or words from two recordings", () => {
    const d = doc("ad blue");
    expect(E.correctRun(d, ["w0"], "  ")).toBe(d);
    d.words[1]!.clipId = "ander";
    expect(E.correctRun(d, ["w0", "w1"], "AdBlue")).toBe(d);
  });
});

describe("lining a word up with the sound", () => {
  const sound = (from: number, to: number) => Array.from({ length: 300 }, (_, i) => (i / 100 >= from && i / 100 < to ? 80 : 2));
  it("moves both edges to where the voice starts and stops", () => {
    const word = E.alignWord(doc("een twee drie"), "w1", sound(0.48, 0.62), 100).words[1]!;
    expect(Math.abs(word.start - 0.48)).toBeLessThanOrEqual(0.011);
    expect(Math.abs(word.end - 0.62)).toBeLessThanOrEqual(0.011);
  });
  it("leaves the word alone in silence or without a waveform", () => {
    const d = doc("een twee drie");
    expect(E.alignWord(d, "w1", sound(0, 0), 100).words[1]).toMatchObject({ start: d.words[1]!.start, end: d.words[1]!.end });
    expect(E.alignWord(d, "w1", [], 100)).toBe(d);
  });
});

describe("output", () => {
  it("names files as agreed", () => {
    expect(exportName({ client: "Booton", video: "Motor onderhoud", version: "Kort · hook A", format: "9:16", short: 2160, extension: "mp4", captions: true })).toBe("booton_motor-onderhoud_kort-hook-a_9x16_4k.mp4");
    expect(exportName({ client: "Café Één", video: "!!", version: "Lang", format: "4:5", short: 1080, extension: "srt", captions: true })).toBe("cafe-een_video_lang_4x5.srt");
  });
  it("never offers more than the source", () => {
    expect(resolutionsFor({ width: 1080, height: 1920 })).toEqual([720, 1080]);
    expect(resolutionsFor({ width: 3840, height: 2160 })).toEqual([720, 1080, 2160]);
    expect(resolutionsFor({ width: 576, height: 1024 })).toEqual([576]);
  });
  it("keeps at least the source's bitrate at high quality", () => {
    const source = { width: 1080, height: 1920, bitrate: 25e6, fps: 50 };
    expect(videoBitrate("hoog", source, source, "avc")).toBeGreaterThanOrEqual(25e6);
    expect(videoBitrate("laag", source, source, "avc")).toBeLessThan(videoBitrate("middel", source, source, "avc"));
  });
  it("writes subtitles from the blocks", () => {
    const { blocks } = buildScene({ ...doc("Hallo daar."), style: DEFAULT_STYLE });
    expect(toSrt(blocks)).toBe("1\n00:00:00,000 --> 00:00:01,200\nHallo daar.\n");
    expect(toVtt(blocks)).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:01.200\nHallo daar.\n");
  });
});
