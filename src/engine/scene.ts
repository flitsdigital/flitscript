import { buildBlocks, timelineWords, type Block, type TimedWord } from "./blocks";
import { place, totalDuration, type Placed } from "./timeline";
import type { CaptionStyle, Format, Size, VersionEdit, Word } from "./types";

/** Everything `renderFrame` and the editor derive from words + edit + style. Pure: same input, same scene. */
export type Scene = {
  format: Format;
  style: CaptionStyle;
  edit: VersionEdit;
  segments: Placed[];
  duration: number;
  /** Hidden words included. */
  words: TimedWord[];
  blocks: Block[];
};

export type SceneInput = { words: readonly Word[]; edit: VersionEdit; format: Format; style: CaptionStyle };

export function buildScene({ words, edit, format, style }: SceneInput): Scene {
  const segments = place(edit.segments);
  const duration = totalDuration(edit.segments);
  const timed = timelineWords(words, segments);
  return { format, style, edit, segments, duration, words: timed, blocks: buildBlocks(timed, edit, style.layout, duration) };
}

const RATIO: Record<Format, readonly [number, number]> = { "9:16": [9, 16], "4:5": [4, 5], "1:1": [1, 1], "16:9": [16, 9] };
const even = (x: number) => Math.round(x / 2) * 2;

/** Frame size for a format whose short side is `short`; even, because 4:2:0 encoders refuse odd sizes. */
export function frameSize(format: Format, short: number): Size {
  const [w, h] = RATIO[format];
  return w <= h ? { width: even(short), height: even((short * h) / w) } : { width: even((short * w) / h), height: even(short) };
}

/** The format a new version starts with: the one closest to the source. */
export function closestFormat({ width, height }: Size): Format {
  const ratio = Math.log(width / height);
  return (Object.keys(RATIO) as Format[]).reduce((best, f) => (distance(f, ratio) < distance(best, ratio) ? f : best));
}
const distance = (f: Format, ratio: number) => Math.abs(Math.log(RATIO[f][0] / RATIO[f][1]) - ratio);

/**
 * Where a clip goes in the frame. It fills the frame as long as that needs no upscaling (a vertical video cropped to
 * 4:5 keeps every pixel's size); otherwise the whole picture stays visible and `renderFrame` fills the rest.
 */
export function fitPicture(source: Size, format: Format, frame: Size): { x: number; y: number; width: number; height: number; fills: boolean } {
  const native = frameSize(format, Math.min(source.width, source.height));
  const cover = Math.max(native.width / source.width, native.height / source.height);
  const contain = Math.min(native.width / source.width, native.height / source.height);
  // 2%: a source a few pixels off its format (1080×1916) should fill, not get hairline bars.
  const fills = cover <= 1.02 || cover / contain <= 1.02;
  const sx = frame.width / source.width;
  const sy = frame.height / source.height;
  const scale = fills ? Math.max(sx, sy) : Math.min(sx, sy);
  const width = source.width * scale;
  const height = source.height * scale;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height, fills };
}
