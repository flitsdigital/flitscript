import type { CaptionStyle, Size } from "./types";

export type LayoutWord = { text: string; emoji: string | null };
/** `x` is the left edge, `y` the vertical middle of the line, both in frame pixels. `emojiX` is the emoji's left edge. */
export type LayoutItem = { index: number; line: number; text: string; x: number; y: number; width: number; emoji: string | null; emojiX: number };
export type BlockLayout = { fontSize: number; items: LayoutItem[]; box: { x: number; y: number; width: number; height: number } };
export type Measure = (text: string, fontSize: number) => number;

/** Captions keep clear of the frame's edges; the right side holds the app's buttons on TikTok and Reels. */
export const MAX_TEXT_WIDTH = 0.76;

export const displayText = (text: string, uppercase: boolean) => (uppercase ? text.toLocaleUpperCase("nl") : text);
export const fontSizeFor = (style: CaptionStyle, frame: Size) => style.font.size * Math.min(frame.width, frame.height);

/** Lays out one block. The chosen size is always honoured: what doesn't fit gets an extra line, never smaller letters. */
export function layoutBlock(words: readonly LayoutWord[], style: CaptionStyle, position: { x: number; y: number }, frame: Size, measure: Measure): BlockLayout {
  const fontSize = fontSizeFor(style, frame);
  // The block behind a highlighted word sticks out on both sides; without extra room it touches the words next to it.
  const pad = Math.max(style.active?.box?.padding ?? 0, style.accent?.box?.padding ?? 0) * fontSize;
  const space = Math.max(measure(" ", fontSize), pad && pad + measure(" ", fontSize) * 0.75);
  const maxWidth = frame.width * MAX_TEXT_WIDTH;
  const emojiGap = fontSize * 0.18;
  const parts = words.map((w) => {
    const text = displayText(w.text, style.uppercase);
    const textWidth = measure(text, fontSize);
    return { text, textWidth, emoji: w.emoji, width: textWidth + (w.emoji ? emojiGap + measure(w.emoji, fontSize) : 0) };
  });

  const lines: number[][] = [];
  let line: number[] = [];
  let width = 0;
  let chars = 0;
  parts.forEach((p, i) => {
    if (line.length && (width + space + p.width > maxWidth || chars + 1 + p.text.length > style.layout.maxChars)) {
      lines.push(line);
      line = [];
    }
    width = line.length ? width + space + p.width : p.width;
    chars = line.length ? chars + 1 + p.text.length : p.text.length;
    line.push(i);
  });
  if (line.length) lines.push(line);

  const lineWidths = lines.map((l) => l.reduce((sum, i) => sum + parts[i]!.width, 0) + space * (l.length - 1));
  const boxWidth = Math.max(0, ...lineWidths);
  const lineHeight = fontSize * style.lineHeight;
  const height = lines.length * lineHeight;
  const left = frame.width * position.x - boxWidth / 2;
  const top = frame.height * position.y - height / 2;

  const items: LayoutItem[] = [];
  lines.forEach((l, row) => {
    const slack = boxWidth - lineWidths[row]!;
    let x = left + (style.align === "left" ? 0 : style.align === "right" ? slack : slack / 2);
    for (const i of l) {
      const p = parts[i]!;
      items.push({ index: i, line: row, text: p.text, x, y: top + lineHeight * (row + 0.5), width: p.textWidth, emoji: p.emoji, emojiX: x + p.textWidth + emojiGap });
      x += p.width + space;
    }
  });
  return { fontSize, items, box: { x: left, y: top, width: boxWidth, height } };
}
