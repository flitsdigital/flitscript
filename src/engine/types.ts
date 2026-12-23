import { z } from "zod";

/** A spoken word. Times are seconds in its own clip, never on the edited timeline. */
export type Word = {
  id: string;
  clipId: string;
  text: string;
  start: number;
  end: number;
  /** 0..1 */
  confidence: number;
  /** What speech recognition heard, when the text was changed since. */
  correctedFrom?: string;
};

/** A piece of a clip on the timeline. Array order is play order. */
export type Segment = { id: string; clipId: string; in: number; out: number };

export const FORMATS = ["9:16", "4:5", "1:1", "16:9"] as const;
export type Format = (typeof FORMATS)[number];
export type Size = { width: number; height: number };

export type LayerId = "captions" | "progress" | "video";
export type Layer = { id: LayerId; visible: boolean; locked: boolean };

/** Everything a version changes about the shared transcript and clips. Block edits hang on word ids, so they survive a style change. */
export type VersionEdit = {
  segments: Segment[];
  hiddenWordIds: string[];
  accentWordIds: string[];
  /** Word id → emoji shown after it. */
  emojis: Record<string, string>;
  /** Forced (`split`) or forbidden (`join`) block border before this word. */
  breaks: Record<string, "split" | "join">;
  /** First word id of a block → its on-screen time, in clip seconds. */
  blockTiming: Record<string, { start: number; end: number; last?: string }>;
  /** Caption centre as a fraction of the frame; null follows the style. */
  position: { x: number; y: number } | null;
  /** What this version changes about its style. The rest keeps following the style of the client. */
  style: Partial<Omit<CaptionStyle, "position">>;
  background: { type: "blur" } | { type: "color"; color: string };
  /** Top to bottom. */
  layers: Layer[];
};

/** What the editor changes and undo restores. `words` is shared by all versions of a video. */
export type EditorDoc = {
  words: Word[];
  edit: VersionEdit;
  format: Format;
  styleId: string | null;
  linkCuts: boolean;
};

export const ANIMATION_IDS = ["none", "fade", "pop", "slide-up", "bounce"] as const;
export type AnimationId = (typeof ANIMATION_IDS)[number];

const color = z.string().regex(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/);
const box = z.object({ color, padding: z.number().min(0).max(2), radius: z.number().min(0).max(1) });
const wordLook = z.object({ color, box: box.nullable() });

/**
 * A caption style as stored per client. Sizes are relative (`font.size` to the frame's short side, everything else to
 * the font size), so preview and 4K export give the same picture.
 */
export const captionStyleSchema = z.object({
  font: z.object({ family: z.string().min(1).max(100), weight: z.number().int().min(100).max(900), size: z.number().min(0.01).max(0.4) }),
  lineHeight: z.number().min(0.8).max(2),
  uppercase: z.boolean(),
  align: z.enum(["left", "center", "right"]),
  position: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  color,
  stroke: z.object({ color, width: z.number().min(0).max(0.5) }).nullable(),
  shadow: z.object({ color, blur: z.number().min(0).max(2), offsetY: z.number().min(-1).max(1) }).nullable(),
  /** Block behind the whole caption. */
  box: box.nullable(),
  /** The word being spoken; null looks like the rest. */
  active: wordLook.nullable(),
  /** Words not spoken yet; opacity 0 makes the caption appear word by word. */
  future: z.object({ color: color.nullable(), opacity: z.number().min(0).max(1) }),
  past: z.object({ color: color.nullable(), opacity: z.number().min(0).max(1) }),
  /** Words marked as accent in the script. */
  accent: wordLook,
  layout: z.object({
    maxWords: z.number().int().min(1).max(20),
    maxChars: z.number().int().min(4).max(60),
    maxLines: z.number().int().min(1).max(5),
    breakOnPause: z.boolean(),
  }),
  animation: z.object({ in: z.enum(ANIMATION_IDS), out: z.enum(["none", "fade"]), duration: z.number().min(0.05).max(1), per: z.enum(["block", "line", "word"]) }),
  progressBar: z.object({ color, height: z.number().min(0.002).max(0.05), position: z.enum(["top", "bottom"]) }).nullable(),
});
export type CaptionStyle = z.infer<typeof captionStyleSchema>;

const idList = z.array(z.string()).catch([]);
/** Loaded edits go through this, so a field added later never crashes an older version. */
export const versionEditSchema = z.object({
  segments: z.array(z.object({ id: z.string(), clipId: z.string(), in: z.number(), out: z.number() })),
  hiddenWordIds: idList,
  accentWordIds: idList,
  emojis: z.record(z.string(), z.string()).catch({}),
  breaks: z.record(z.string(), z.enum(["split", "join"])).catch({}),
  blockTiming: z.record(z.string(), z.object({ start: z.number(), end: z.number(), last: z.string().optional() })).catch({}),
  position: z.object({ x: z.number(), y: z.number() }).nullable().catch(null),
  style: captionStyleSchema.omit({ position: true }).partial().catch({}),
  background: z.union([z.object({ type: z.literal("blur") }), z.object({ type: z.literal("color"), color })]).catch({ type: "blur" }),
  layers: z
    .array(z.object({ id: z.enum(["captions", "progress", "video"]), visible: z.boolean(), locked: z.boolean() }))
    .length(3)
    .catch(() => defaultLayers()),
});

export const defaultLayers = (): Layer[] => [
  { id: "captions", visible: true, locked: false },
  { id: "progress", visible: true, locked: false },
  { id: "video", visible: true, locked: false },
];

export const emptyEdit = (segments: Segment[]): VersionEdit => ({
  segments,
  hiddenWordIds: [],
  accentWordIds: [],
  emojis: {},
  breaks: {},
  blockTiming: {},
  position: null,
  style: {},
  background: { type: "blur" },
  layers: defaultLayers(),
});
