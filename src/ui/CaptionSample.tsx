import { useEffect, useMemo, useRef } from "react";
import { renderCaptions } from "../engine/render";
import { buildScene, type Scene } from "../engine/scene";
import { emptyEdit, type CaptionStyle, type Size, type Word } from "../engine/types";
import { useFont } from "../fonts/client-fonts";
import { cn } from "./cn";

const word = (id: string, text: string, start: number, end: number): Word => ({ id, clipId: "voorbeeld", text, start, end, confidence: 1 });
const WORDS = [word("a", "moet", 0, 0.3), word("b", "je", 0.3, 0.5), word("c", "wel", 0.5, 1.2)];
const EDIT = { ...emptyEdit([{ id: "s", clipId: "voorbeeld", in: 0, out: 1.6 }]), accentWordIds: [] as string[] };

/** A caption style in small, drawn by the same code as the video itself. */
export function CaptionSample({ style, className }: { style: CaptionStyle; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ready = useFont(style.font.family, style.font.weight);
  const scene = useMemo((): Scene => {
    // Always these three words on one line in the middle, whatever the style's own limits are.
    const fitted: CaptionStyle = { ...style, position: { x: 0.5, y: 0.5 }, layout: { maxWords: 3, maxChars: 40, maxLines: 1, breakOnPause: false } };
    return buildScene({ words: WORDS, edit: EDIT, format: "16:9", style: fitted });
  }, [style]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const size: Size = { width: Math.round(el.clientWidth * devicePixelRatio), height: Math.round(el.clientHeight * devicePixelRatio) };
      if (!size.width || !size.height) return;
      Object.assign(el, size);
      const ctx = el.getContext("2d")!;
      if (!ready) return;
      // The size that makes this style's own letters 40% of the sample: big enough to judge, always inside.
      const wanted = 0.3 * (style.font.size / 0.062) ** 0.5;
      const enlarged = { ...scene, style: { ...scene.style, font: { ...scene.style.font, size: wanted } } };
      renderCaptions(ctx, 0.9, enlarged, size);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [scene, ready, style.font.size]);
  return (
    <span className={cn("block h-[54px] overflow-hidden rounded-[7px] bg-[linear-gradient(165deg,#3a3029,#15110d)]", className)}>
      <canvas ref={canvas} aria-hidden className="size-full" />
    </span>
  );
}
