import { enter, exitOpacity } from "./animations";
import { activeIndex, type Block } from "./blocks";
import { layoutBlock, type BlockLayout } from "./layout";
import { fitPicture, type Scene } from "./scene";
import type { CaptionStyle, Size } from "./types";

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Rect = { x: number; y: number; width: number; height: number };
/** A decoded frame, already in SDR and upright. */
export type Picture = Size & { draw: (ctx: Ctx2D, x: number, y: number, width: number, height: number) => void };

const fontString = (style: CaptionStyle, size: number) => `${style.font.weight} ${size}px "${style.font.family}", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`;
/** Boxes are flatter than wide: letters already have room above and below in their line. */
const BOX_VERTICAL = 0.5;

// Measuring text is the expensive part, so each block keeps its layouts. Blocks are rebuilt on every edit.
const layouts = new WeakMap<Block, { key: string; layout: BlockLayout }>();
function layoutFor(ctx: Ctx2D, block: Block, scene: Scene, size: Size): BlockLayout {
  const { style } = scene;
  const position = scene.edit.position ?? style.position;
  const key = `${size.width}x${size.height}|${position.x},${position.y}|${JSON.stringify(style)}`;
  const hit = layouts.get(block);
  if (hit?.key === key) return hit.layout;
  ctx.save();
  const layout = layoutBlock(block.words, style, position, size, (text, fontSize) => {
    ctx.font = fontString(style, fontSize);
    return ctx.measureText(text).width;
  });
  ctx.restore();
  layouts.set(block, { key, layout });
  return layout;
}

function roundRect(ctx: Ctx2D, { x, y, width, height }: Rect, radius: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
  ctx.fill();
}

function outer(layout: BlockLayout, padding: number): Rect {
  const { box } = layout;
  return { x: box.x - padding, y: box.y - padding * BOX_VERTICAL, width: box.width + padding * 2, height: box.height + padding * 2 * BOX_VERTICAL };
}

/** Where the caption at `time` sits, for hit-testing and dragging in the editor. */
export function captionRect(ctx: Ctx2D, time: number, scene: Scene, size: Size): { block: Block; rect: Rect } | null {
  const block = scene.blocks[activeIndex(scene.blocks, time)];
  if (!block) return null;
  const layout = layoutFor(ctx, block, scene, size);
  return { block, rect: outer(layout, (scene.style.box?.padding ?? 0.2) * layout.fontSize) };
}

export function renderCaptions(ctx: Ctx2D, time: number, scene: Scene, size: Size): void {
  const index = activeIndex(scene.blocks, time);
  const block = scene.blocks[index];
  if (!block) return;
  const { style } = scene;
  const layout = layoutFor(ctx, block, scene, size);
  const { fontSize, box } = layout;
  const { animation } = style;

  const blockIn = animation.per === "block" ? enter(animation.in, time, block.start, animation.duration) : { opacity: 1, scale: 1, y: 0 };
  const out = animation.out === "fade" ? exitOpacity(time, block.start, block.end, scene.blocks[index + 1]?.start ?? Infinity) : 1;
  const opacity = blockIn.opacity * out;
  if (opacity <= 0) return;

  // A word stays the spoken one until the next begins, so short gaps don't flicker.
  let spoken = -1;
  block.words.forEach((w, i) => {
    if (w.start <= time + 1e-4) spoken = i;
  });
  const lineStart = new Map<number, number>();
  for (const item of layout.items) if (!lineStart.has(item.line)) lineStart.set(item.line, block.words[item.index]!.start);

  ctx.save();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  ctx.translate(cx, cy + blockIn.y * fontSize);
  ctx.scale(blockIn.scale, blockIn.scale);
  ctx.translate(-cx, -cy);
  ctx.globalAlpha = opacity;
  if (style.box) roundRect(ctx, outer(layout, style.box.padding * fontSize), style.box.radius * fontSize, style.box.color);

  ctx.font = fontString(style, fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  // Centre on the capitals, not on the em box: fonts disagree wildly about where the em box's middle is.
  const caps = ctx.measureText("H");
  const baseline = (caps.actualBoundingBoxAscent - caps.actualBoundingBoxDescent) / 2;

  for (const item of layout.items) {
    const word = block.words[item.index]!;
    const state = item.index === spoken ? "active" : item.index < spoken ? "past" : "future";
    const start = animation.per === "word" ? word.start : (lineStart.get(item.line) ?? word.start);
    const move = animation.per === "block" ? { opacity: 1, scale: 1, y: 0 } : enter(animation.in, time, start, animation.duration);
    const tone = state === "future" ? style.future : state === "past" ? style.past : null;
    const alpha = opacity * move.opacity * (tone?.opacity ?? 1);
    if (alpha <= 0) continue;

    const look = state === "active" && style.active ? style.active : word.accent ? style.accent : null;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(item.x + item.width / 2, item.y + move.y * fontSize);
    ctx.scale(move.scale, move.scale);
    if (look?.box) {
      const pad = look.box.padding * fontSize;
      const height = Math.min(fontSize * 1.02 + pad * 2 * BOX_VERTICAL, fontSize * Math.max(style.lineHeight, 1) + pad);
      roundRect(ctx, { x: -item.width / 2 - pad, y: -height / 2, width: item.width + pad * 2, height }, look.box.radius * fontSize, look.box.color);
    }
    const color = look?.color ?? tone?.color ?? style.color;
    // On a block of its own a word needs no outline or shadow to stay readable.
    if (!look?.box) {
      if (style.shadow) {
        ctx.shadowColor = style.shadow.color;
        ctx.shadowBlur = style.shadow.blur * fontSize;
        ctx.shadowOffsetY = style.shadow.offsetY * fontSize;
      }
      if (style.stroke && style.stroke.width > 0) {
        ctx.strokeStyle = style.stroke.color;
        // Strokes are centred on the outline; double the width so the visible outside part matches the setting.
        ctx.lineWidth = style.stroke.width * fontSize * 2;
        ctx.strokeText(item.text, 0, baseline);
        ctx.shadowColor = "transparent"; // the outline cast it already
      }
    }
    ctx.fillStyle = color;
    ctx.fillText(item.text, 0, baseline);
    if (item.emoji) {
      ctx.shadowColor = "transparent";
      ctx.textAlign = "left";
      ctx.fillText(item.emoji, item.emojiX - item.x - item.width / 2, baseline);
    }
    ctx.restore();
  }
  ctx.restore();
}

let blurCanvas: OffscreenCanvas | null = null;
/** The picture itself, enlarged, blurred and darkened. Blurring a tiny copy costs next to nothing, also at 4K. */
function drawBlur(ctx: Ctx2D, picture: Picture, size: Size) {
  const long = 96;
  const scale = long / Math.max(size.width, size.height);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  blurCanvas ??= new OffscreenCanvas(width, height);
  if (blurCanvas.width !== width || blurCanvas.height !== height) Object.assign(blurCanvas, { width, height });
  const small = blurCanvas.getContext("2d")!;
  // Bigger than the frame, so the blur doesn't pull in transparent edges.
  const cover = Math.max(width / picture.width, height / picture.height) * 1.2;
  small.filter = "blur(4px)";
  picture.draw(small, (width - picture.width * cover) / 2, (height - picture.height * cover) / 2, picture.width * cover, picture.height * cover);
  small.filter = "none";
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(blurCanvas, 0, 0, size.width, size.height);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, 0, size.width, size.height);
}

function drawPicture(ctx: Ctx2D, scene: Scene, picture: Picture, size: Size) {
  const fit = fitPicture(picture, scene.format, size);
  if (!fit.fills) {
    if (scene.edit.background.type === "blur") drawBlur(ctx, picture, size);
    else {
      ctx.fillStyle = scene.edit.background.color;
      ctx.fillRect(0, 0, size.width, size.height);
    }
  }
  picture.draw(ctx, fit.x, fit.y, fit.width, fit.height);
}

/**
 * One frame of a version, picture and captions together. The editor's preview and the export both call this and nothing
 * else, which is what makes them equal. Pure: no clock, no DOM, only its arguments.
 */
export function renderFrame(ctx: Ctx2D, time: number, scene: Scene, picture: Picture | null, size: Size, options: { captions: boolean } = { captions: true }): void {
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size.width, size.height);
  for (const layer of [...scene.edit.layers].reverse()) {
    if (!layer.visible) continue;
    if (layer.id === "video" && picture) drawPicture(ctx, scene, picture, size);
    if (layer.id === "captions" && options.captions) renderCaptions(ctx, time, scene, size);
    if (layer.id === "progress" && options.captions && scene.style.progressBar && scene.duration > 0) {
      const bar = scene.style.progressBar;
      const height = Math.max(1, Math.round(bar.height * Math.min(size.width, size.height)));
      ctx.fillStyle = bar.color;
      ctx.fillRect(0, bar.position === "top" ? 0 : size.height - height, size.width * Math.min(1, Math.max(0, time / scene.duration)), height);
    }
  }
}
