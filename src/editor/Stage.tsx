import { ChevronDown, Eye, EyeOff, GripVertical, Layers, Lock, LockOpen } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer, type RefObject } from "react";
import { captionRect, renderFrame } from "../engine/render";
import { fitPicture, frameSize } from "../engine/scene";
import { newId } from "../engine/timeline";
import { FORMATS, type Format, type Layer, type LayerId, type Size } from "../engine/types";
import { cn } from "../ui/cn";
import { ColorPicker } from "../ui/ColorPicker";
import { Button, Menu, Popover, Segmented, Spinner } from "../ui/kit";
import { useEditor, usePlayer } from "./context";

/**
 * What each app lays over a vertical video, as a share of the frame. The apps publish no exact numbers and move things
 * around; these are on the safe side.
 */
const ZONES = {
  tiktok: { label: "TikTok", top: 0.07, bottom: 0.2, right: 0.14, sideFrom: 0.36 },
  reels: { label: "Reels", top: 0.12, bottom: 0.2, right: 0.13, sideFrom: 0.46 },
  shorts: { label: "Shorts", top: 0.1, bottom: 0.18, right: 0.14, sideFrom: 0.4 },
} as const;
type Zone = keyof typeof ZONES | "uit";
const ZONE_KEY = "flitscript.safezone";
const readZone = (): Zone => {
  const saved = localStorage.getItem(ZONE_KEY);
  return saved === "uit" || (saved && saved in ZONES) ? (saved as Zone) : "tiktok";
};

export function Stage() {
  const { doc, player } = useEditor();
  const area = useRef<HTMLDivElement>(null);
  const [zone, setZone] = useState<Zone>(readZone);
  const [box, setBox] = useState<Size | null>(null);
  const { format } = doc;

  useLayoutEffect(() => {
    const el = area.current!;
    const measure = () => {
      const { width, height } = frameSize(format, 1080);
      const scale = Math.min(el.clientWidth / width, el.clientHeight / height);
      setBox({ width: Math.floor(width * scale), height: Math.floor(height * scale) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [format]);

  const failed = usePlayer(player, (p) => !!p.error);
  const waiting = usePlayer(player, (p) => p.waiting || (!p.picture && !p.error));
  const zones = zone !== "uit" && format === "9:16" ? ZONES[zone] : null;

  return (
    <>
      <div className="absolute top-3 right-3 z-10 flex gap-1.5">
        <FormatMenu />
        <Menu
          trigger={
            <button type="button" aria-pressed={!!zones} disabled={format !== "9:16"} title={format === "9:16" ? undefined : "Safe zones horen bij 9:16"} className={CHIP}>
              {zones ? zones.label : "Safe zone"} <ChevronDown />
            </button>
          }
          items={[
            { heading: "Hier zitten de knoppen van de app" },
            ...(Object.keys(ZONES) as (keyof typeof ZONES)[]).map((id) => ({ label: ZONES[id].label, checked: zone === id, onSelect: () => choose(id) })),
            "-",
            { label: "Uit", checked: zone === "uit", onSelect: () => choose("uit") },
          ]}
        />
        <LayersMenu />
      </div>
      <div className="flex h-full items-center justify-center px-7 pt-14 pb-6">
        <div ref={area} className="flex size-full items-center justify-center">
          {box && (
            <div className="relative overflow-hidden rounded-lg bg-black shadow-[0_30px_80px_rgb(0_0_0/0.6)]" style={box}>
              <Canvas box={box} />
              {zones && (
                <div aria-hidden className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-x-0 top-0 border-b border-dashed border-[#7fb2ff]/50 bg-accent/8" style={{ height: `${zones.top * 100}%` }} />
                  <div className="absolute right-0 border-y border-l border-dashed border-[#7fb2ff]/50 bg-accent/8" style={{ top: `${zones.sideFrom * 100}%`, bottom: `${zones.bottom * 100}%`, width: `${zones.right * 100}%`, borderBottom: 0 }} />
                  <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-[#7fb2ff]/50 bg-accent/8" style={{ height: `${zones.bottom * 100}%` }} />
                </div>
              )}
              <CaptionHandle box={box} />
              {waiting && (
                <span className="enter pointer-events-none absolute inset-0 flex items-center justify-center delay-300">
                  <Spinner className="size-6 text-white/70" />
                </span>
              )}
              {failed && (
                <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 p-6 text-center">
                  <p className="text-[13px] text-balance text-soft">De video kon niet worden geladen.</p>
                  <Button size="sm" onClick={player.retry}>
                    Opnieuw proberen
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );

  function choose(next: Zone) {
    localStorage.setItem(ZONE_KEY, next);
    setZone(next);
  }
}

const CHIP =
  "press flex h-[30px] items-center gap-1 rounded-lg border border-[#26262a] bg-surface px-2.5 text-[12.5px] font-medium text-ink hover:bg-active disabled:opacity-40 aria-pressed:border-accent-line aria-pressed:bg-accent-bg aria-pressed:text-accent-ink data-[state=open]:bg-active [&_svg]:size-3 [&_svg]:text-muted";

function Canvas({ box }: { box: Size }) {
  const { player, scene, fontReady } = useEditor();
  const canvas = useRef<HTMLCanvasElement>(null);
  const pressed = useRef({ x: 0, y: 0 });
  // Standing still you want to read the caption, not catch it halfway through coming in.
  const still = useMemo(() => ({ ...scene, style: { ...scene.style, animation: { ...scene.style.animation, in: "none", out: "none" } as const } }), [scene]);
  useEffect(() => {
    const el = canvas.current!;
    // Sharp on a retina screen, but never more than the light copy can use.
    const short = Math.min(1080, Math.round(Math.min(box.width, box.height) * devicePixelRatio));
    const size = frameSize(scene.format, short);
    if (el.width !== size.width || el.height !== size.height) Object.assign(el, size);
    const ctx = el.getContext("2d", { alpha: false })!;
    let frame = 0;
    const draw = () => {
      frame = 0;
      renderFrame(ctx, player.time, player.playing ? scene : still, player.picture, size, { captions: fontReady });
    };
    // While playing the player already ticks once per screen refresh; otherwise several changes share one drawing.
    const request = () => {
      if (player.playing) return draw();
      frame ||= requestAnimationFrame(draw);
    };
    const stop = player.subscribe(request);
    request();
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [player, scene, still, box, fontReady]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label="Voorbeeld van de video"
      className="size-full"
      onPointerDown={(e) => void (pressed.current = { x: e.clientX, y: e.clientY })}
      // A drag on a locked caption ends here as well; only a real click plays.
      onClick={(e) => Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y) < 4 && player.toggle()}
    />
  );
}

/** The outline around the caption on screen: drag it to move the captions of this version. */
function CaptionHandle({ box }: { box: Size }) {
  const { player, scene, change, doc, fontReady } = useEditor();
  const handle = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const [dragging, setDragging] = useState(false);
  const layer = doc.edit.layers.find((l) => l.id === "captions")!;
  const usable = layer.visible && !layer.locked && fontReady;

  useEffect(() => {
    if (!usable) return;
    const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
    const size = frameSize(scene.format, 540);
    const place = () => {
      const el = handle.current;
      if (!el) return;
      const hit = captionRect(ctx, player.time, scene, size);
      el.style.display = hit ? "" : "none";
      if (!hit) return;
      const k = box.width / size.width;
      el.style.transform = `translate(${hit.rect.x * k}px, ${hit.rect.y * k}px)`;
      el.style.width = `${hit.rect.width * k}px`;
      el.style.height = `${hit.rect.height * k}px`;
    };
    place();
    return player.subscribe(place);
  }, [player, scene, box, usable]);

  const onPointerDown = (e: Pointer<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    player.pause();
    const from = doc.edit.position ?? scene.style.position;
    const home = scene.style.position;
    const start = { x: e.clientX, y: e.clientY };
    const gesture = newId();
    const near = (value: number, points: number[], pixels: number) => points.find((p) => Math.abs(p - value) * pixels < 6);
    const move = (ev: globalThis.PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (Math.hypot(dx, dy) < 3) return;
      setDragging(true);
      const x = Math.min(0.95, Math.max(0.05, from.x + dx / box.width));
      const y = Math.min(0.97, Math.max(0.03, from.y + dy / box.height));
      const snapX = near(x, [0.5, home.x], box.width);
      const snapY = near(y, [0.5, home.y], box.height);
      setGuides({ x: snapX === 0.5, y: snapY === 0.5 });
      change((d) => ({ ...d, edit: { ...d.edit, position: { x: snapX ?? x, y: snapY ?? y } } }), { gesture });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      setGuides({ x: false, y: false });
      setDragging(false);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up, { once: true });
    target.addEventListener("pointercancel", up, { once: true });
  };

  if (!usable) return null;
  return (
    <>
      {guides.x && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-accent" />}
      {guides.y && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-accent" />}
      <div
        ref={handle}
        onPointerDown={onPointerDown}
        className={cn("absolute top-0 left-0 cursor-grab touch-none rounded-[10px] outline-[1.5px] outline-offset-4 outline-transparent transition-[outline-color] duration-150 hover:outline-accent", dragging && "cursor-grabbing outline-accent")}
      />
    </>
  );
}

function FormatMenu() {
  const { doc, change, state } = useEditor();
  const [open, setOpen] = useState(false);
  const { background, segments } = doc.edit;
  const fills = segments.every((s) => {
    const meta = state.clips.find((c) => c.id === s.clipId)?.meta as unknown as Size | undefined;
    return !meta || fitPicture(meta, doc.format, frameSize(doc.format, 1080)).fills;
  });
  const color = background.type === "color" ? background.color : "#000000";
  return (
    <Popover
      align="end"
      open={open}
      onOpenChange={setOpen}
      className="flex w-64 flex-col gap-4 p-3"
      trigger={
        <button type="button" aria-label={`Formaat: ${doc.format}`} className={CHIP}>
          {doc.format} <ChevronDown />
        </button>
      }
    >
      <div role="radiogroup" aria-label="Formaat" className="grid grid-cols-4 gap-1">
        {FORMATS.map((f) => {
          const { width, height } = frameSize(f, 18);
          const k = 30 / Math.max(width, height);
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={doc.format === f}
              onClick={() => change((d) => ({ ...d, format: f as Format }))}
              className="press group flex h-[68px] flex-col items-center justify-end gap-2 rounded-lg pb-2 text-[12.5px] font-medium text-muted hover:text-ink aria-checked:bg-press aria-checked:text-ink"
            >
              <span className="rounded-[3px] border-[1.5px] border-current" style={{ width: width * k, height: height * k }} />
              {f}
            </button>
          );
        })}
      </div>
      {fills ? (
        <p className="px-1 text-xs text-muted">De video vult dit formaat.</p>
      ) : (
        <div className="flex flex-col gap-2 border-t border-line2 pt-3">
          <span className="px-1 text-[13px] text-dim">Achter de video</span>
          <Segmented
            label="Achtergrond"
            value={background.type}
            options={[
              { value: "blur", label: "Vervaagd beeld" },
              { value: "color", label: "Kleur" },
            ]}
            onChange={(type) => change((d) => ({ ...d, edit: { ...d.edit, background: type === "blur" ? { type } : { type, color } } }))}
          />
          {background.type === "color" && <ColorPicker label="Kleur" value={color} onChange={(c) => change((d) => ({ ...d, edit: { ...d.edit, background: { type: "color", color: c } } }), { gesture: "achtergrond" })} />}
        </div>
      )}
    </Popover>
  );
}

const LAYER_NAME: Record<LayerId, string> = { captions: "Captions", progress: "Voortgangsbalk", video: "Video" };
const ROW = 38;
function LayersMenu() {
  const { doc, change, scene } = useEditor();
  const list = useRef<HTMLUListElement>(null);
  const { layers } = doc.edit;
  const patch = (id: LayerId, p: Partial<Layer>) => change((d) => ({ ...d, edit: { ...d.edit, layers: d.edit.layers.map((l) => (l.id === id ? { ...l, ...p } : l)) } }));
  const move = (id: LayerId, to: number, gesture?: string) =>
    change(
      (d) => {
        const from = d.edit.layers.findIndex((l) => l.id === id);
        if (from === to || to < 0 || to >= d.edit.layers.length) return d;
        const rest = d.edit.layers.filter((l) => l.id !== id);
        rest.splice(to, 0, d.edit.layers[from]!);
        return { ...d, edit: { ...d.edit, layers: rest } };
      },
      { gesture },
    );
  const drag = (e: Pointer<HTMLButtonElement>, id: LayerId, ref: RefObject<HTMLUListElement | null>) => {
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const top = ref.current!.getBoundingClientRect().top;
    const gesture = newId();
    const onMove = (ev: globalThis.PointerEvent) => move(id, Math.min(layers.length - 1, Math.max(0, Math.floor((ev.clientY - top) / ROW))), gesture);
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", () => target.removeEventListener("pointermove", onMove), { once: true });
  };
  return (
    <Popover
      align="end"
      className="w-72 p-1.5"
      trigger={
        <button type="button" className={CHIP}>
          <Layers className="size-3.5!" /> Lagen
        </button>
      }
    >
      <ul ref={list}>
        {layers.map((l, i) => {
          const empty = l.id === "progress" && !scene.style.progressBar;
          return (
            <li key={l.id} style={{ height: ROW }} className="flex items-center gap-1 rounded-lg pr-1 hover:bg-press">
              <button
                type="button"
                aria-label={`${LAYER_NAME[l.id]} verplaatsen (pijltjes omhoog en omlaag)`}
                disabled={l.locked}
                onPointerDown={(e) => drag(e, l.id, list)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  move(l.id, i + (e.key === "ArrowUp" ? -1 : 1));
                }}
                className="flex h-full w-7 cursor-grab touch-none items-center justify-center rounded-md text-faint active:cursor-grabbing disabled:opacity-30"
              >
                <GripVertical className="size-3.5" />
              </button>
              <span className={cn("flex-1 truncate", (!l.visible || empty) && "text-faint")}>
                {LAYER_NAME[l.id]}
                {empty && <span className="text-xs"> · staat uit</span>}
              </span>
              <Toggle on={l.locked} label={l.locked ? "Ontgrendelen" : "Vergrendelen"} onClick={() => patch(l.id, { locked: !l.locked })}>
                {l.locked ? <Lock /> : <LockOpen />}
              </Toggle>
              <Toggle on={l.visible} label={l.visible ? "Verbergen" : "Tonen"} onClick={() => patch(l.id, { visible: !l.visible })}>
                {l.visible ? <Eye /> : <EyeOff />}
              </Toggle>
            </li>
          );
        })}
      </ul>
    </Popover>
  );
}
const Toggle = ({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className={cn("press flex size-7 items-center justify-center rounded-md hover:bg-active [&_svg]:size-3.5", on ? "text-ink" : "text-faint")}>
    {children}
  </button>
);
