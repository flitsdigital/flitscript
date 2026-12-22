import { Combine, Copy, Minus, Pause, Play, Plus, RefreshCw, Scissors, SplitSquareHorizontal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from "react";
import { preciseClock } from "../app/format";
import { activeIndex, MIN_BLOCK, type Block } from "../engine/blocks";
import { joinBlock, setBlockTiming, setSegments, setWordTiming, splitBlock } from "../engine/edits";
import { moveSegment, newId, snap, trimSegment, type Placed } from "../engine/timeline";
import type { EditorDoc } from "../engine/types";
import type { Strip } from "../media/prepare";
import { cn } from "../ui/cn";
import { ContextMenu, IconButton, Tip } from "../ui/kit";
import { useClipActions } from "./clips";
import { useEditor, usePlayer } from "./context";
import type { Player } from "./player";
import { useStrips } from "./strips";

const PAD = 14;
const RULER = 18;
const BLOCKS = { top: RULER, height: 32 };
const VIDEO = { top: BLOCKS.top + BLOCKS.height + 6, height: 46 };
const SOUND = { top: VIDEO.top + VIDEO.height + 6, height: 30 };
const HEIGHT = SOUND.top + SOUND.height + 12;
const MAX_ZOOM = 500;
const SNAP = 7;

/** The innermost handler takes a press. Not with stopPropagation: open menus must see it too, to close. */
const taken = new WeakSet<Event>();
const take = (e: Pointer) => e.button === 0 && !taken.has(e.nativeEvent) && !!taken.add(e.nativeEvent);

/** Follows a drag until release. Reports only real movement, so a click stays a click. */
function follow(e: Pointer, onMove: (dx: number, event: PointerEvent) => void, onEnd?: (moved: boolean) => void) {
  const x = e.clientX;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (!moved && Math.abs(ev.clientX - x) < 3) return;
    moved = true;
    onMove(ev.clientX - x, ev);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onEnd?.(moved);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

export function Timeline() {
  const ed = useEditor();
  const { scene, player, change, selection, select, state, doc } = ed;
  const strips = useStrips(state.clips);
  const clips = useClipActions();
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  // The scale stays put during a drag, also when the video gets shorter: the edge has to follow the mouse.
  const [held, setHeld] = useState<number | null>(null);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [drop, setDrop] = useState<number | null>(null);

  const duration = Math.max(scene.duration, 0.1);
  const fit = Math.max(0.1, (view.width - PAD * 2) / duration);
  // To begin with: everything if that is readable, else close enough to read the words.
  const pps = held ?? Math.min(MAX_ZOOM, Math.max(fit, zoom ?? 64));
  const x = (time: number) => PAD + time * pps;

  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setView({ left: el.scrollLeft, width: el.clientWidth });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Zooms around a point that stays where it is: the cursor, or the playhead for the buttons. */
  const zoomTo = useCallback(
    (next: number, anchor?: number) => {
      const el = scroller.current!;
      const value = Math.min(MAX_ZOOM, Math.max(fit, next));
      const at = anchor ?? Math.min(Math.max(PAD + player.time * pps - el.scrollLeft, 0), el.clientWidth);
      const time = (el.scrollLeft + at - PAD) / pps;
      setZoom(value);
      requestAnimationFrame(() => (el.scrollLeft = PAD + time * value - at));
    },
    [fit, pps, player],
  );
  useEffect(() => {
    const el = scroller.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault(); // pinch on a trackpad arrives as ctrl + wheel
        zoomTo(pps * Math.exp(-e.deltaY * 0.01), e.clientX - el.getBoundingClientRect().left);
      } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomTo, pps]);

  const timeAt = (clientX: number) => Math.min(duration, Math.max(0, (clientX - scroller.current!.getBoundingClientRect().left + scroller.current!.scrollLeft - PAD) / pps));
  const scrub = (e: Pointer) => {
    if (!take(e)) return;
    player.seek(timeAt(e.clientX));
    follow(e, (_, ev) => player.seek(timeAt(ev.clientX)));
  };

  /** Snap points on the timeline: the playhead, cuts, and where words begin and end. */
  const snapTo = (time: number, except: readonly number[] = []) => {
    const points = [player.time, ...scene.segments.flatMap((s) => [s.at, s.end]), ...scene.words.flatMap((w) => [w.start, w.end])].filter((p) => !except.some((x) => Math.abs(x - p) < 1e-4));
    const to = snap(time, points, SNAP / pps);
    setSnapLine(to === time ? null : to);
    return to;
  };
  /** One drag on the timeline: always computed from how it was at the start, and one step to undo. */
  const dragDoc = (e: Pointer, next: (start: EditorDoc, dt: number) => { doc: EditorDoc; seek?: number }) => {
    if (!take(e)) return;
    e.preventDefault();
    const gesture = newId();
    const start = doc;
    setHeld(pps);
    follow(
      e,
      (dx) => {
        const { doc: result, seek } = next(start, dx / pps);
        change(() => result, { gesture, seek });
      },
      () => {
        setSnapLine(null);
        setHeld(null);
      },
    );
  };

  const dragBlockEdge = (e: Pointer, block: Block, edge: "start" | "end") => {
    const first = scene.words.find((w) => w.key === block.words[0]!.key)!;
    const shift = first.segment.at - first.segment.in;
    dragDoc(e, (start, dt) => {
      const to = snapTo(block[edge] + dt, [block[edge]]);
      const from = edge === "start" ? Math.max(0, Math.min(to, block.end - MIN_BLOCK)) : block.start;
      const until = edge === "end" ? Math.min(duration, Math.max(to, block.start + MIN_BLOCK)) : block.end;
      return { doc: setBlockTiming(start, block.words[0]!.id, block.words.at(-1)!.id, from - shift, until - shift) };
    });
  };
  /** The border between two words of a block: where the first stops and the next begins. */
  const dragWordEdge = (e: Pointer, block: Block, index: number) => {
    const w = scene.words.find((x) => x.key === block.words[index]!.key)!;
    const previous = scene.words.find((x) => x.key === block.words[index - 1]!.key)!;
    const shift = w.segment.at - w.segment.in;
    dragDoc(e, (start, dt) => {
      const to = snapTo(w.start + dt, [w.start, previous.end]) - shift;
      const touching = w.start - previous.end < 0.05;
      const moved = setWordTiming(start, w.id, Math.min(to, w.word.end - 0.04), w.word.end);
      const now = moved.words.find((x) => x.id === w.id)!;
      return { doc: touching && previous.word.clipId === w.word.clipId ? setWordTiming(moved, previous.id, previous.word.start, now.start) : moved };
    });
  };
  const dragTrim = (e: Pointer, segment: Placed, edge: "in" | "out") => {
    const clipLength = strips.get(segment.clipId) ? lengthOf(segment.clipId) : segment.out;
    select({ kind: "segment", id: segment.id });
    player.pause();
    const points = doc.words.filter((w) => w.clipId === segment.clipId).flatMap((w) => [w.start, w.end]);
    dragDoc(e, (start, dt) => {
      const wanted = snap(segment[edge] + dt, points, SNAP / pps);
      const segments = trimSegment(start.edit.segments, segment.id, edge, wanted, clipLength);
      const now = segments.find((s) => s.id === segment.id)!;
      return { doc: setSegments(start, segments), seek: edge === "in" ? segment.at : segment.at + now.out - now.in - 0.01 };
    });
  };
  const lengthOf = (clipId: string) => {
    const meta = state.clips.find((c) => c.id === clipId)?.meta as unknown as { duration: number; startTime: number } | undefined;
    return meta ? meta.duration - meta.startTime : Infinity;
  };
  const dragSegment = (e: Pointer, segment: Placed) => {
    if (!take(e)) return;
    const others = scene.segments;
    let index = segment.index;
    follow(
      e,
      (_, ev) => {
        if (others.length < 2) return;
        const time = timeAt(ev.clientX);
        const over = others.filter((s) => (s.at + s.end) / 2 < time).length;
        index = over > segment.index ? over - 1 : over;
        setDrop(over < others.length ? others[over]!.at : duration);
      },
      (moved) => {
        setDrop(null);
        if (moved && index !== segment.index) change((d) => setSegments(d, moveSegment(d.edit.segments, segment.id, index)));
        if (!moved) {
          select({ kind: "segment", id: segment.id });
          player.seek(timeAt(e.clientX));
        }
      },
    );
  };

  const [from, to] = [(view.left - 200 - PAD) / pps, (view.left + view.width + 200 - PAD) / pps];
  const blocks = scene.blocks.filter((b) => b.end >= from && b.start <= to);
  const firstBlock = blocks[0] ? scene.blocks.indexOf(blocks[0]) : 0;
  // A long video zoomed out: slivers nobody can read or hit, and thousands of them make every change slow.
  const crowded = blocks.length > 400;
  const active = usePlayer(player, () => activeIndex(scene.blocks, player.time));
  const indexOf = useMemo(() => new Map(scene.words.map((w, i) => [w.key, i])), [scene.words]);
  const wordRange = selection?.kind === "words" ? selection : null;

  const selectBlock = (block: Block) => {
    const first = indexOf.get(block.words[0]!.key)!;
    select({ kind: "words", from: first, to: indexOf.get(block.words[block.words.length - 1]!.key)! });
  };

  return (
    <>
      <div data-timeline className="flex h-14 items-center gap-3 px-3.5">
        <PlayButton player={player} />
        <Time player={player} duration={scene.duration} />
        <Tip label="Splitsen op de afspeelpositie" keys="S">
          <button type="button" onClick={ed.split} className="press flex h-[30px] items-center gap-1.5 rounded-lg border border-[#26262a] bg-raised px-2.5 text-[12.5px] font-medium hover:bg-active">
            <Scissors className="size-3.5" /> Split
          </button>
        </Tip>
        <Tip label="Nog een opname in deze video zetten">
          <button type="button" onClick={clips.add} className="press flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-dim hover:bg-active hover:text-ink">
            <Plus className="size-3.5" /> Clip
          </button>
        </Tip>
        <div className="flex-1" />
        <IconButton label="Uitzoomen" side="top" className="size-7" disabled={pps <= fit * 1.001} onClick={() => zoomTo(pps / 1.4)}>
          <Minus />
        </IconButton>
        <input
          type="range"
          aria-label="Zoom van de tijdlijn"
          className="slider w-[90px]!"
          min={0}
          max={1}
          step={0.01}
          value={Math.log(pps / fit) / Math.log(MAX_ZOOM / fit) || 0}
          style={{ "--fill": `${(Math.log(pps / fit) / Math.log(MAX_ZOOM / fit)) * 100}%` } as React.CSSProperties}
          onChange={(e) => zoomTo(fit * (MAX_ZOOM / fit) ** Number(e.target.value))}
        />
        <IconButton label="Inzoomen" side="top" className="-ml-1 size-7" disabled={pps >= MAX_ZOOM} onClick={() => zoomTo(pps * 1.4)}>
          <Plus />
        </IconButton>
      </div>

      <div ref={scroller} onScroll={(e) => setView({ left: e.currentTarget.scrollLeft, width: e.currentTarget.clientWidth })} className="scroll relative overflow-y-hidden overscroll-x-contain">
        <div className="relative" style={{ width: Math.max(view.width, PAD * 2 + duration * pps), height: HEIGHT }} onPointerDown={scrub}>
          <Drawing view={view} pps={pps} segments={scene.segments} strips={strips} duration={duration} />

          {/* Captions */}
          {crowded && (
            <div className="pointer-events-none absolute rounded-[7px] border border-[#26262a] bg-[#1c1c1f] text-[11.5px] text-muted" style={{ left: x(0), width: duration * pps, top: BLOCKS.top, height: BLOCKS.height }}>
              <span className="sticky left-3 inline-flex h-full items-center px-2.5">Zoom in om de captions te zien</span>
            </div>
          )}
          {(crowded ? [] : blocks).map((b, i) => {
            const index = firstBlock + i;
            const width = Math.max(2, (b.end - b.start) * pps - 3);
            const first = indexOf.get(b.words[0]!.key)!;
            const last = indexOf.get(b.words[b.words.length - 1]!.key)!;
            const selected = !!wordRange && wordRange.from <= last && wordRange.to >= first;
            const previous = scene.blocks[index - 1];
            return (
              <ContextMenu
                key={b.key}
                onOpen={() => selectBlock(b)}
                items={() => {
                  // The word under the playhead, else the middle one, is where a caption splits.
                  const under = b.words.findIndex((w) => player.time >= w.start && player.time < w.end);
                  const at = b.words[under > 0 ? under : Math.ceil(b.words.length / 2)];
                  return [
                    { label: at && b.words.length > 1 ? `Splitsen bij “${at.text}”` : "Splitsen", icon: <SplitSquareHorizontal />, disabled: b.words.length < 2 || !at, onSelect: () => change((d) => splitBlock(d, at!.id, b.words[0]!.id)) },
                    { label: "Samenvoegen met vorige", icon: <Combine />, disabled: !previous, onSelect: () => change((d) => joinBlock(d, b.words[0]!.id, previous!.words[0]!.id)) },
                    doc.edit.blockTiming[b.words[0]!.id] && {
                      label: "Timing herstellen",
                      icon: <RefreshCw />,
                      onSelect: () =>
                        change((d) => {
                          const { [b.words[0]!.id]: _gone, ...blockTiming } = d.edit.blockTiming;
                          return { ...d, edit: { ...d.edit, blockTiming } };
                        }),
                    },
                    "-",
                    { label: doc.linkCuts ? "Knippen" : "Verbergen", icon: <Trash2 />, keys: "Delete", onSelect: ed.removeSelection },
                  ];
                }}
              >
                <div
                  onPointerDown={(e) => {
                    if (!take(e)) return;
                    selectBlock(b);
                    player.seek(Math.max(timeAt(e.clientX), b.start));
                    follow(e, (_, ev) => player.seek(timeAt(ev.clientX)));
                  }}
                  className={cn(
                    "group absolute flex overflow-hidden rounded-[7px] border border-[#26262a] bg-[#1c1c1f] text-[11.5px] text-dim transition-colors duration-100 hover:border-[#3a3a42]",
                    index === active && "border-accent-line bg-accent-bg text-[#cfe0ff]",
                    selected && "border-accent text-ink",
                  )}
                  style={{ left: x(b.start), width, top: BLOCKS.top, height: BLOCKS.height }}
                >
                  {b.words.map((w, i) => {
                    const start = i ? w.start : b.start;
                    const end = b.words[i + 1]?.start ?? b.end;
                    const w_ = (end - start) * pps;
                    return (
                      <span key={w.key} className={cn("relative flex h-full shrink-0 items-center justify-center overflow-hidden", i > 0 && "border-l border-white/8", w.accent && "font-semibold text-accent-ink")} style={{ width: i === b.words.length - 1 ? undefined : w_, flex: i === b.words.length - 1 ? 1 : undefined }}>
                        {w_ > 14 && <span className="truncate px-1">{w.text}</span>}
                        {i > 0 && <span onPointerDown={(e) => dragWordEdge(e, b, i)} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize hover:bg-accent/60" />}
                      </span>
                    );
                  })}
                  <Edge side="left" onPointerDown={(e) => dragBlockEdge(e, b, "start")} />
                  <Edge side="right" onPointerDown={(e) => dragBlockEdge(e, b, "end")} />
                </div>
              </ContextMenu>
            );
          })}

          {/* Video */}
          {scene.segments
            .filter((s) => s.end >= from && s.at <= to)
            .map((s) => {
              const selected = selection?.kind === "segment" && selection.id === s.id;
              return (
                <ContextMenu
                  key={s.id}
                  onOpen={() => select({ kind: "segment", id: s.id })}
                  items={() => [
                    { label: "Splitsen op de afspeelpositie", icon: <Scissors />, keys: "S", onSelect: ed.split },
                    { label: "Kopiëren", icon: <Copy />, keys: "⌘C", onSelect: ed.copy },
                    "-",
                    { label: "Bronbestand vervangen…", icon: <RefreshCw />, onSelect: () => clips.replace(s.clipId) },
                    "-",
                    { label: "Weghalen", icon: <Trash2 />, keys: "Delete", danger: true, disabled: scene.segments.length < 2, onSelect: ed.removeSelection },
                  ]}
                >
                  <div
                    onPointerDown={(e) => dragSegment(e, s)}
                    className={cn("group absolute rounded-[7px] border border-white/10 hover:border-white/25", selected && "border-accent shadow-[0_0_0_1px_var(--color-accent)] hover:border-accent")}
                    style={{ left: x(s.at), width: Math.max(2, (s.end - s.at) * pps - 2), top: VIDEO.top, height: VIDEO.height }}
                  >
                    <Edge side="left" wide onPointerDown={(e) => dragTrim(e, s, "in")} />
                    <Edge side="right" wide onPointerDown={(e) => dragTrim(e, s, "out")} />
                  </div>
                </ContextMenu>
              );
            })}

          {snapLine !== null && <span aria-hidden className="pointer-events-none absolute top-2 bottom-2 w-px bg-accent" style={{ left: x(snapLine) }} />}
          {drop !== null && <span aria-hidden className="pointer-events-none absolute w-[3px] -translate-x-1/2 rounded-full bg-accent" style={{ left: x(drop), top: VIDEO.top - 3, height: VIDEO.height + 6 }} />}
          <Playhead player={player} pps={pps} scroller={scroller} onPointerDown={scrub} />
        </div>
      </div>
      {clips.dialog}
    </>
  );
}

const Edge = ({ side, wide, onPointerDown }: { side: "left" | "right"; wide?: boolean; onPointerDown: (e: Pointer) => void }) => (
  <span
    onPointerDown={onPointerDown}
    className={cn("absolute inset-y-0 z-10 flex cursor-ew-resize items-center justify-center opacity-0 transition-opacity duration-100 group-hover:opacity-100", wide ? "w-2.5" : "w-1.5", side === "left" ? "left-0 rounded-l-[6px]" : "right-0 rounded-r-[6px]", wide ? "bg-white/85" : "bg-accent")}
  >
    {wide && <span className="h-3.5 w-px bg-black/50" />}
  </span>
);

function PlayButton({ player }: { player: Player }) {
  const playing = usePlayer(player, (p) => p.playing);
  return (
    <Tip label={playing ? "Pauzeren" : "Afspelen"} keys="Spatie" side="top">
      <button type="button" aria-label={playing ? "Pauzeren" : "Afspelen"} onClick={player.toggle} className="press flex size-9 items-center justify-center rounded-full bg-paper text-ground hover:bg-white [&_svg]:size-4">
        {playing ? <Pause className="fill-current" strokeWidth={0} /> : <Play className="translate-x-px fill-current" strokeWidth={0} />}
      </button>
    </Tip>
  );
}

function Time({ player, duration }: { player: Player; duration: number }) {
  const time = usePlayer(player, (p) => preciseClock(p.time));
  return (
    <span className="min-w-[104px] text-[13px]">
      {time} <span className="text-faint">/ {preciseClock(duration)}</span>
    </span>
  );
}

function Playhead({ player, pps, scroller, onPointerDown }: { player: Player; pps: number; scroller: React.RefObject<HTMLDivElement | null>; onPointerDown: (e: Pointer) => void }) {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const left = PAD + player.time * pps;
      if (line.current) line.current.style.transform = `translateX(${left}px)`;
      const box = scroller.current;
      // Turns the page when the playhead runs out of view; no constant scrolling under your eyes.
      if (box && player.playing && (left > box.scrollLeft + box.clientWidth - 40 || left < box.scrollLeft)) box.scrollLeft = left - 80;
    };
    place();
    return player.subscribe(place);
  }, [player, pps, scroller]);
  return (
    <div ref={line} className="pointer-events-none absolute inset-y-0 left-0 z-20 w-0">
      <span className="absolute top-2 bottom-2 -left-px w-0.5 rounded-full bg-paper" />
      <span
        onPointerDown={onPointerDown}
        className="pointer-events-auto absolute top-0.5 -left-1.5 size-3 cursor-ew-resize rounded-[3px] bg-paper"
      />
    </div>
  );
}

const images = new WeakMap<Strip, HTMLImageElement[]>();
function framesOf(strip: Strip, onLoad: () => void): HTMLImageElement[] {
  let list = images.get(strip);
  if (!list) {
    list = strip.frames.map((src) => Object.assign(new Image(), { src }));
    images.set(strip, list);
  }
  if (list.some((i) => !i.complete)) void Promise.allSettled(list.map((i) => i.decode())).then(onLoad);
  return list;
}

/** Ruler, frames and sound on one canvas the size of what is in view: a half-hour video costs the same as a short one. */
function Drawing({ view, pps, segments, strips, duration }: { view: { left: number; width: number }; pps: number; segments: readonly Placed[]; strips: Map<string, Strip>; duration: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const ratio = devicePixelRatio;
    const width = Math.round(view.width * ratio);
    const height = Math.round(HEIGHT * ratio);
    if (el.width !== width || el.height !== height) Object.assign(el, { width, height });
    const ctx = el.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, view.width, HEIGHT);
    const screenX = (time: number) => PAD + time * pps - view.left;

    // Ruler: a label at least every 80 pixels.
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 80) ?? 600;
    ctx.font = '10.5px Inter, system-ui, sans-serif';
    ctx.textBaseline = "middle";
    for (let t = Math.max(0, Math.floor((view.left - PAD) / pps / step) * step); t <= duration && screenX(t) < view.width; t += step) {
      ctx.fillStyle = "#6e6e76";
      const label = step < 1 ? preciseClock(t) : preciseClock(t).slice(0, -2);
      // At the very end there is no room left to read it.
      if (screenX(t) + 4 + ctx.measureText(label).width <= Math.max(view.width - view.left, screenX(duration) + PAD)) ctx.fillText(label, screenX(t) + 4, 8);
      ctx.fillStyle = "#2a2a2f";
      ctx.fillRect(Math.round(screenX(t)), 4, 1, 8);
    }

    for (const s of segments) {
      const left = screenX(s.at);
      const right = screenX(s.end) - 2;
      if (right < 0 || left > view.width) continue;
      const a = Math.max(0, left);
      const b = Math.min(view.width, right);
      const strip = strips.get(s.clipId);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, VIDEO.top, Math.max(1, right - left), VIDEO.height, 7);
      ctx.fillStyle = "#26201b";
      ctx.fill();
      ctx.clip();
      const frames = strip && framesOf(strip, () => redraw((n) => n + 1));
      const sample = frames?.find((f) => f.complete && f.naturalWidth);
      if (frames?.length && sample) {
        const tile = (VIDEO.height * sample.naturalWidth) / sample.naturalHeight;
        // Tiles are tied to the clip, so trimming the front doesn't make them swim.
        const origin = left - s.in * pps;
        const length = clipLength(strip!);
        for (let i = Math.floor((a - origin) / tile); origin + i * tile < b; i++) {
          const image = frames[Math.min(frames.length - 1, Math.max(0, Math.floor((((i + 0.5) * tile) / pps / length) * frames.length)))]!;
          if (image.complete && image.naturalWidth) ctx.drawImage(image, origin + i * tile, VIDEO.top, tile + 0.5, VIDEO.height);
        }
        ctx.fillStyle = "rgb(0 0 0 / 0.18)";
        ctx.fillRect(a, VIDEO.top, b - a, VIDEO.height);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, SOUND.top, Math.max(1, right - left), SOUND.height, 6);
      ctx.fillStyle = "#101012";
      ctx.fill();
      ctx.clip();
      if (strip) {
        ctx.fillStyle = "#7f8cff";
        const middle = SOUND.top + SOUND.height / 2;
        // Bars on a fixed grid of the clip, for the same reason.
        const bar = 3;
        const origin = left - s.in * pps;
        for (let i = Math.floor((a - origin) / bar); origin + i * bar < b; i++) {
          const from = Math.floor(((i * bar) / pps) * strip.peaksPerSecond);
          const to = Math.max(from + 1, Math.ceil((((i + 1) * bar) / pps) * strip.peaksPerSecond));
          let peak = 0;
          for (let p = Math.max(0, from); p < to && p < strip.peaks.length; p++) peak = Math.max(peak, strip.peaks[p]!);
          const h = Math.max(1, (peak / 100) * (SOUND.height - 6));
          ctx.fillRect(origin + i * bar, middle - h / 2, 2, h);
        }
      }
      ctx.restore();
    }
  });
  return <canvas ref={canvas} aria-hidden className="pointer-events-none sticky left-0 block" style={{ width: view.width, height: HEIGHT }} />;
}
const clipLength = (strip: Strip) => strip.peaks.length / strip.peaksPerSecond || 1;
