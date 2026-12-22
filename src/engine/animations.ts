import type { AnimationId, CaptionStyle } from "./types";

/** `y` is in font sizes, so motion scales with the caption. */
export type Transform = { opacity: number; scale: number; y: number };

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
const easeOutBack = (x: number) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2;

export const ANIMATIONS: Record<AnimationId, { label: string; at: (progress: number) => Transform }> = {
  none: { label: "Geen", at: (p) => ({ opacity: p > 0 ? 1 : 0, scale: 1, y: 0 }) },
  fade: { label: "Fade", at: (p) => ({ opacity: easeOutCubic(p), scale: 1, y: 0 }) },
  pop: { label: "Pop", at: (p) => ({ opacity: clamp01(p * 3), scale: 0.8 + 0.2 * easeOutBack(p), y: 0 }) },
  "slide-up": { label: "Slide-up", at: (p) => ({ opacity: easeOutCubic(p), scale: 1, y: 0.6 * (1 - easeOutCubic(p)) }) },
  // The word is there from the start and hops when it is spoken.
  bounce: { label: "Bounce", at: (p) => ({ opacity: 1, scale: 1, y: -0.18 * Math.sin(Math.PI * p) }) },
};

/** The transform at `t` of something that comes in at `start`. Exactly at `start` it has begun, so no frame is lost. */
export function enter(id: AnimationId, t: number, start: number, duration: number): Transform {
  if (t < start) return ANIMATIONS[id].at(0);
  return ANIMATIONS[id].at(clamp01(Math.max(t - start, 1e-4) / duration));
}

/** The style as it looks standing still: you want to read the caption then, not catch it halfway through coming in. */
export function atRest(style: CaptionStyle): CaptionStyle {
  // With "bounce" every word is there from the start; per word the others would wait for their turn.
  const per = style.animation.in === "bounce" ? "block" : style.animation.per;
  return { ...style, animation: { ...style.animation, in: "none", out: "none", per } };
}

/**
 * Opacity in a block's last moments. Only fades when silence follows: back-to-back captions would flicker.
 */
export function exitOpacity(t: number, start: number, end: number, nextStart: number): number {
  if (nextStart - end < 0.05) return 1;
  return clamp01((end - t) / Math.min(0.2, (end - start) / 3));
}
