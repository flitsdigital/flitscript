import { describe, expect, it } from "vitest";
import { atRest, enter, exitOpacity } from "./animations";
import { buildBlocks, timelineWords } from "./blocks";
import { layoutBlock } from "./layout";
import { DEFAULT_STYLE, PRESETS } from "./presets";
import { buildScene, closestFormat, fitPicture, frameSize } from "./scene";
import { place, removeRange } from "./timeline";
import { captionStyleSchema, emptyEdit, versionEditSchema, type Segment, type Word } from "./types";

const say = (text: string, gap = 0.05): Word[] => {
  let t = 0;
  return text.split(" ").map((w, i) => {
    const word: Word = { id: `w${i}`, clipId: "c", text: w, start: t, end: t + 0.3, confidence: 1 };
    t += 0.3 + gap;
    return word;
  });
};
const whole: Segment[] = [{ id: "s", clipId: "c", in: 0, out: 20 }];
const layout = DEFAULT_STYLE.layout;
const texts = (words: Word[], edit = emptyEdit(whole), limits = layout) =>
  buildScene({ words, edit, format: "9:16", style: { ...DEFAULT_STYLE, layout: limits } }).blocks.map((b) => b.words.map((w) => w.text).join(" "));

describe("blocks", () => {
  it("breaks on punctuation, limits and pauses", () => {
    expect(texts(say("Hoelang gaat zo’n motor mee? Dat leg ik uit."))).toEqual(["Hoelang gaat zo’n", "motor mee?", "Dat leg ik", "uit."]);
    const words = say("een twee drie");
    words[1]!.end = 0.4;
    words[2]!.start = 2;
    words[2]!.end = 2.3;
    expect(texts(words)).toEqual(["een twee", "drie"]);
    expect(texts(words, undefined, { ...layout, breakOnPause: false })).toEqual(["een twee drie"]);
  });
  it("never leaves a lone letter", () => {
    expect(texts(say("dat is wat u doet"), undefined, { ...layout, maxWords: 3 })).toEqual(["dat is wat", "u doet"]);
    expect(texts(say("ga naar huis u"), undefined, { ...layout, maxWords: 3 })).toEqual(["ga naar huis u"]);
  });
  it("skips hidden words, and shows nothing when all are hidden", () => {
    const words = say("Eh nee ruim een miljoen");
    expect(texts(words, { ...emptyEdit(whole), hiddenWordIds: ["w0"] })[0]).toBe("nee ruim een");
    expect(texts(words, { ...emptyEdit(whole), hiddenWordIds: words.map((w) => w.id) })).toEqual([]);
  });
  it("keeps the editor's own borders, timing and accents when the style changes", () => {
    const words = say("een twee drie vier vijf zes");
    const edit = { ...emptyEdit(whole), breaks: { w1: "split" as const, w3: "join" as const }, blockTiming: { w1: { start: 0.2, end: 1.9 } }, accentWordIds: ["w4"] };
    for (const maxWords of [2, 3, 6]) {
      const { blocks } = buildScene({ words, edit, format: "9:16", style: { ...DEFAULT_STYLE, layout: { ...layout, maxWords } } });
      expect(blocks[0]!.words).toHaveLength(1);
      expect(blocks[1]!.start).toBeCloseTo(0.2);
      expect(blocks.flatMap((b) => b.words).filter((w) => w.accent).map((w) => w.id)).toEqual(["w4"]);
    }
  });
  it("shows a word on a cut once or not at all, never half", () => {
    const words = say("een twee drie vier");
    for (let cut = 0.1; cut < 1.3; cut += 0.05) {
      const segments = removeRange(whole, cut, cut + 0.4);
      const ids = timelineWords(words, place(segments)).map((w) => w.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it("moves words along with dragged block edges and never overlaps", () => {
    const words = say("een twee. drie vier.");
    const edit = { ...emptyEdit(whole), blockTiming: { w0: { start: 0, end: 5 } } };
    const { blocks } = buildScene({ words, edit, format: "9:16", style: DEFAULT_STYLE });
    expect(blocks[0]!.end).toBeLessThanOrEqual(blocks[1]!.start);
    blocks.forEach((b) => b.words.forEach((w) => expect(w.start >= b.start - 1e-9 && w.end <= b.end + 1e-9).toBe(true)));
  });
  it("drops a dragged edge when the caption gets other words", () => {
    const words = say("een twee drie vier");
    const edit = { ...emptyEdit(whole), blockTiming: { w0: { start: 0, end: 0.5, last: "w1" } } };
    const end = (maxWords: number) => buildScene({ words, edit, format: "9:16", style: { ...DEFAULT_STYLE, layout: { ...layout, maxWords } } }).blocks[0]!;
    expect(end(2).end).toBeCloseTo(0.5);
    expect(end(4).words).toHaveLength(4);
    expect(end(4).end).toBeGreaterThan(1.2);
  });
  it("never runs into another recording, but does linger over a cut within one", () => {
    const words = [...say("een twee"), { id: "x", clipId: "d", text: "drie", start: 1, end: 1.3, confidence: 1 }];
    const parts = (second: string): Segment[] => [{ id: "a", clipId: "c", in: 0, out: 0.7 }, { id: "b", clipId: second, in: 0.9, out: 3 }];
    const show = (second: string) => buildScene({ words, edit: emptyEdit(parts(second)), format: "9:16", style: { ...DEFAULT_STYLE, layout: { ...layout, breakOnPause: false } } }).blocks;
    expect(show("d").map((b) => b.words.map((w) => w.text).join(" "))).toEqual(["een twee", "drie"]);
    expect(show("d")[0]!.end).toBe(0.7);
    expect(show("c")[0]!.end).toBeCloseTo(1.15);
  });
  it("ends with the video", () => {
    const words = say("een twee");
    const short: Segment[] = [{ id: "s", clipId: "c", in: 0, out: 0.7 }];
    expect(buildBlocks(timelineWords(words, place(short)), emptyEdit(short), layout, place(short))[0]!.end).toBe(0.7);
  });
});

describe("frame", () => {
  it("has even sizes in every format", () => {
    expect(frameSize("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
    expect(frameSize("4:5", 2160)).toEqual({ width: 2160, height: 2700 });
    expect(frameSize("16:9", 720)).toEqual({ width: 1280, height: 720 });
    expect(closestFormat({ width: 1080, height: 1916 })).toBe("9:16");
  });
  it("fills without upscaling and otherwise shows the whole picture", () => {
    const portrait = { width: 1080, height: 1920 };
    expect(fitPicture(portrait, "4:5", frameSize("4:5", 1080))).toMatchObject({ fills: true, width: 1080, y: -285 });
    expect(fitPicture(portrait, "16:9", frameSize("16:9", 1080))).toMatchObject({ fills: false, height: 1080 });
    expect(fitPicture({ width: 720, height: 1280 }, "4:5", frameSize("4:5", 1080)).fills).toBe(true);
    expect(fitPicture({ width: 1080, height: 1916 }, "9:16", frameSize("9:16", 1080)).fills).toBe(true);
  });
});

describe("layout", () => {
  const measure = (text: string, size: number) => text.length * size * 0.6;
  const words = [{ text: "moet", emoji: null }, { text: "je", emoji: "🔥" }, { text: "wel", emoji: null }];
  it("is the same picture at preview and 4K size", () => {
    const small = layoutBlock(words, DEFAULT_STYLE, DEFAULT_STYLE.position, frameSize("9:16", 360), measure);
    const large = layoutBlock(words, DEFAULT_STYLE, DEFAULT_STYLE.position, frameSize("9:16", 2160), measure);
    small.items.forEach((item, i) => {
      expect(large.items[i]!.x).toBeCloseTo(item.x * 6, 4);
      expect(large.items[i]!.y).toBeCloseTo(item.y * 6, 4);
    });
  });
  it("leaves room for an emoji and aligns lines", () => {
    const l = layoutBlock(words, DEFAULT_STYLE, { x: 0.5, y: 0.5 }, { width: 1080, height: 1920 }, measure);
    expect(l.items[2]!.x).toBeGreaterThan(l.items[1]!.emojiX);
    const narrow = { ...DEFAULT_STYLE, align: "left" as const, layout: { ...layout, maxChars: 7 } };
    const lines = layoutBlock(words, narrow, { x: 0.5, y: 0.5 }, { width: 1080, height: 1920 }, measure).items;
    expect(lines[2]!.line).toBe(1);
    expect(lines[2]!.x).toBeCloseTo(lines[0]!.x);
  });
});

describe("space around a highlighted word", () => {
  const measure = (text: string, size: number) => text.length * size * 0.25;
  const words = [{ text: "om", emoji: null }, { text: "de", emoji: null }];
  const gap = (style: typeof DEFAULT_STYLE) => {
    const { items, fontSize } = layoutBlock(words, style, { x: 0.5, y: 0.5 }, { width: 1080, height: 1920 }, measure);
    return (items[1]!.x - items[0]!.x - items[0]!.width) / fontSize;
  };
  it("keeps its block off the neighbours and leaves other styles alone", () => {
    const box = { color: "#FF0000", padding: 0.4, radius: 0.2 };
    const plain = { ...DEFAULT_STYLE, active: null, accent: { color: "#FFFFFF", box: null } };
    expect(gap(plain)).toBeCloseTo(0.25);
    expect(gap({ ...plain, active: { color: "#FFFFFF", box } })).toBeGreaterThan(box.padding + 0.1);
    expect(gap({ ...plain, accent: { color: "#FFFFFF", box } })).toBeGreaterThan(box.padding + 0.1);
  });
});

describe("animation", () => {
  it("shows something on the very first frame and settles exactly", () => {
    for (const id of ["none", "fade", "pop", "slide-up", "bounce"] as const) {
      expect(enter(id, 1, 1, 0.2).opacity).toBeGreaterThan(0);
      expect(enter(id, 9, 1, 0.2)).toEqual({ opacity: 1, scale: 1, y: expect.closeTo(0, 9) });
    }
  });
  it("shows every word at rest, also when they hop in one by one", () => {
    const still = (per: "word" | "line") => atRest({ ...DEFAULT_STYLE, animation: { in: "bounce", out: "fade", duration: 0.2, per } }).animation;
    expect(still("word")).toMatchObject({ in: "none", out: "none", per: "block" });
    expect(atRest({ ...DEFAULT_STYLE, animation: { in: "pop", out: "fade", duration: 0.2, per: "word" } }).animation.per).toBe("word");
  });
  it("fades out only before silence", () => {
    expect(exitOpacity(1.99, 0, 2, 2)).toBe(1);
    expect(exitOpacity(1.99, 0, 2, 5)).toBeLessThan(0.1);
  });
});

it("ships valid presets and survives old or damaged edits", () => {
  for (const p of PRESETS) expect(captionStyleSchema.safeParse(p.style).success, p.id).toBe(true);
  expect(versionEditSchema.parse({ segments: whole, layers: "stuk" }).layers).toHaveLength(3);
});
