import { useQuery } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate, useSearch } from "@tanstack/react-router";
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Copy, MoreHorizontal, Play, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as Pointer, type ReactNode } from "react";
import { plural } from "../app/format";
import { must, supabase } from "../data/db";
import { atRest } from "../engine/animations";
import { useFileUrl } from "../data/files";
import { createStyle, deleteStyle, updateClient, updateStyle, useStyles, useVideos, type ClientWithCount, type Style } from "../data/queries";
import { ANIMATIONS } from "../engine/animations";
import { DEFAULT_STYLE, PRESETS } from "../engine/presets";
import { captionRect, renderFrame, type Picture } from "../engine/render";
import { buildScene } from "../engine/scene";
import { captionStyleSchema, emptyEdit, type AnimationId, type CaptionStyle, type Size, type Word } from "../engine/types";
import { loadClientFonts, useFont, withKnownFont } from "../fonts/client-fonts";
import { addCustomFont, nearestWeight, useFontFamilies } from "../fonts/fonts";
import { CaptionSample } from "../ui/CaptionSample";
import { cn } from "../ui/cn";
import { ColorPicker } from "../ui/ColorPicker";
import { Button, Dialog, FormDialog, IconButton, Input, Menu, Segmented, Select, Skeleton, Slider, Switch } from "../ui/kit";
import { toast } from "../ui/toast";
import { addMedia } from "./ClientPage";

export function StyleGallery({ client }: { client: ClientWithCount }) {
  const { stijl, terug } = useSearch({ from: "/shell/klant/$clientId" });
  const navigate = useNavigate();
  const styles = useStyles(client.id);
  const fonts = useQuery({ queryKey: ["fonts", client.id], queryFn: () => loadClientFonts(client.id).then(() => true), staleTime: 0 });
  const [creating, setCreating] = useState(false);
  const list = styles.data;
  const current = list?.find((s) => s.id === stijl) ?? list?.find((s) => s.id === client.default_style_id) ?? list?.[0];
  const open = (id: string) => void navigate({ to: "/klant/$clientId", params: { clientId: client.id }, search: { tab: "stijlen", stijl: id, terug }, replace: true });

  if (!list || fonts.isPending)
    return (
      <div className="flex gap-5">
        <Skeleton className="h-64 w-[180px]" />
        <Skeleton className="mx-auto h-[516px] w-[290px]" />
        <Skeleton className="h-[420px] w-[310px]" />
      </div>
    );
  return (
    <>
      {terug && <BackLink versionId={terug} />}
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex w-[180px] shrink-0 flex-col gap-2">
          <div role="radiogroup" aria-label="Caption styles" className="flex flex-col gap-2">
            {list.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === current?.id}
                onClick={() => open(s.id)}
                className="press flex flex-col gap-2 rounded-xl border border-active bg-surface p-2 text-left text-[13px] font-medium hover:border-[#3a3a42] aria-checked:border-accent-line aria-checked:bg-accent-bg"
              >
                <CaptionSample style={withKnownFont(s.config)} className="h-[60px] w-full rounded-lg" />
                <span className="flex justify-between gap-2 px-0.5">
                  <span className="truncate">{s.name}</span>
                  {s.id === client.default_style_id && (
                    <span title="Standaard voor nieuwe video's" className="text-[#7fb2ff]">
                      ★
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setCreating(true)} className="press flex h-10 items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#34343a] text-[13px] font-medium text-dim hover:border-[#4a4a52] hover:text-ink">
            <Plus className="size-3.5" /> Nieuwe stijl
          </button>
        </div>
        {current && <StyleEditor key={current.id} client={client} style={current} only={list.length === 1} onOpen={open} />}
      </div>
      <NewStyle open={creating} onClose={() => setCreating(false)} client={client} styles={list} onCreated={open} />
    </>
  );
}

function BackLink({ versionId }: { versionId: string }) {
  const version = useQuery({ queryKey: ["versions", "back", versionId], queryFn: () => must(supabase.from("versions").select("id, video:videos!inner(id, title)").eq("id", versionId).maybeSingle().throwOnError()) });
  if (!version.data) return null;
  return (
    <Link to="/video/$videoId" params={{ videoId: version.data.video.id }} search={{ versie: versionId }} className="press -mt-2 self-start text-[13px] text-muted hover:text-ink">
      ← Terug naar {version.data.video.title}
    </Link>
  );
}

/* ---------------------------------------------------------------- new style */

function NewStyle({ open, onClose, client, styles, onCreated }: { open: boolean; onClose: () => void; client: ClientWithCount; styles: readonly Style[]; onCreated: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const names = new Set(styles.map((s) => s.name));
  const make = async (key: string, name: string, config: CaptionStyle) => {
    setBusy(key);
    try {
      let unique = name;
      for (let i = 2; names.has(unique); i++) unique = `${name} ${i}`;
      const { id } = await createStyle(client, unique, config, styles.length === 0);
      onClose();
      onCreated(id);
    } catch (error) {
      toast.error(error);
    } finally {
      setBusy(null);
    }
  };
  const card = (key: string, name: string, config: CaptionStyle, wanted: string) => (
    <button key={key} type="button" disabled={!!busy} aria-busy={busy === key} onClick={() => void make(key, wanted, config)} className="press flex flex-col gap-2 rounded-xl border border-active bg-raised p-2 text-left text-[13px] font-medium hover:border-[#3a3a42] disabled:opacity-60">
      <CaptionSample style={withKnownFont(config)} className="h-[72px] w-full rounded-lg" />
      <span className="truncate px-0.5">{name}</span>
    </button>
  );
  return (
    <Dialog open={open} onClose={onClose} title="Nieuwe stijl" description="Kies waar je mee begint. Alles is daarna aan te passen." className="max-w-2xl">
      <div className="grid grid-cols-3 gap-3">{PRESETS.map((p) => card(p.id, p.name, p.style, `${client.name} ${p.name.toLowerCase()}`))}</div>
      {styles.length > 0 && (
        <>
          <h3 className="pt-1 text-[13px] font-medium text-dim">Of begin met een kopie</h3>
          <div className="grid grid-cols-3 gap-3">{styles.map((s) => card(s.id, s.name, s.config, `${s.name} kopie`))}</div>
        </>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- editing one style */

function StyleEditor({ client, style, only, onOpen }: { client: ClientWithCount; style: Style; only: boolean; onOpen: (id: string) => void }) {
  const [name, setName] = useState(style.name);
  const [draft, setDraft] = useState<CaptionStyle>(() => withKnownFont(style.config));
  const [saved, setSaved] = useState(() => JSON.stringify([style.name, draft]));
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isDefault = client.default_style_id === style.id;
  const dirty = JSON.stringify([name, draft]) !== saved;

  // How many versions change along when this is saved. One without a style of its own follows the default.
  const used = useQuery({
    queryKey: ["versions", "style", style.id, isDefault],
    queryFn: async () => {
      const mine = `caption_style_id.eq.${style.id}`;
      const { count, error } = await supabase
        .from("versions")
        .select("id, videos!inner(client_id)", { count: "exact", head: true })
        .eq("videos.client_id", client.id)
        .or(isDefault ? `${mine},caption_style_id.is.null` : mine);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const save = async () => {
    setBusy(true);
    try {
      const config = captionStyleSchema.parse(draft);
      const title = name.trim() || style.name;
      await updateStyle(style.id, { name: title, config });
      setName(title);
      setSaved(JSON.stringify([title, draft]));
      toast.success("Stijl opgeslagen");
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Never lose work quietly: going to another style or page asks first.
  const blocker = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: () => dirty, withResolver: true });

  return (
    <>
      <StylePreview client={client} style={draft} onMove={(position) => setDraft((d) => ({ ...d, position }))} />
      <div className="flex w-[310px] shrink-0 flex-col rounded-[14px] border border-active bg-surface text-[13px]">
        <div className="flex flex-col gap-3 border-b border-active px-4 py-3.5">
          <div className="flex items-center gap-1">
            <Input aria-label="Naam van de stijl" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-[38px] text-[15px] font-semibold" />
            <Menu
              trigger={
                <IconButton label="Meer">
                  <MoreHorizontal />
                </IconButton>
              }
              items={[
                { label: "Dupliceren", icon: <Copy />, onSelect: () => void createStyle(client, `${style.name} kopie`, draft).then((s) => onOpen(s.id), toast.error) },
                "-",
                { label: "Verwijderen", icon: <Trash2 />, danger: true, disabled: only || isDefault, onSelect: () => setDeleting(true) },
              ]}
            />
          </div>
          <label className="flex items-center gap-2.5 text-soft">
            <Switch
              checked={isDefault}
              disabled={isDefault}
              label="Standaard voor nieuwe video's"
              onChange={() => void updateClient(client.id, { default_style_id: style.id }).then(() => toast.success(`${name} is nu de standaard voor ${client.name}`), toast.error)}
            />
            Standaard voor nieuwe video's
          </label>
        </div>
        <Controls client={client} style={draft} set={setDraft} />
        <div className="sticky bottom-0 flex flex-col gap-2 rounded-b-[14px] border-t border-active bg-surface px-4 py-3.5">
          <Button variant="primary" size="lg" disabled={!dirty} loading={busy} onClick={() => void save()}>
            Opslaan
          </Button>
          <span className="text-center text-xs text-faint">{used.data === undefined ? " " : used.data === 0 ? "Nog in geen enkele versie gebruikt" : `Wordt bijgewerkt in ${plural(used.data, "versie", "versies")}`}</span>
        </div>
      </div>
      <Dialog
        open={blocker.status === "blocked"}
        onClose={() => blocker.reset?.()}
        title="Wijzigingen opslaan?"
        description={`Je hebt “${name}” aangepast, maar nog niet opgeslagen.`}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => blocker.proceed?.()}>
              Niet opslaan
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void save().then((ok) => (ok ? blocker.proceed?.() : blocker.reset?.()))}>
              Opslaan
            </Button>
          </>
        }
      />
      <FormDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`“${style.name}” verwijderen?`}
        description={used.data ? `${plural(used.data, "versie gebruikt", "versies gebruiken")} deze stijl en ${used.data === 1 ? "krijgt" : "krijgen"} de standaardstijl.` : "Dit kun je niet terugdraaien."}
        submit="Verwijderen"
        danger
        onSubmit={() => deleteStyle(style.id)}
      />
    </>
  );
}

/* ---------------------------------------------------------------- preview */

const TEXT = ["Dan", "moet", "je", "wel", "weten", "hoe", "het", "werkt", "voordat", "je", "begint."];
const WORDS: Word[] = TEXT.map((text, i) => ({ id: `w${i}`, clipId: "voorbeeld", text, start: 0.15 + i * 0.36, end: 0.15 + i * 0.36 + 0.34, confidence: 1 }));
const LENGTH = 0.15 + TEXT.length * 0.36 + 0.4;
const EDIT = { ...emptyEdit([{ id: "s", clipId: "voorbeeld", in: 0, out: LENGTH }]), accentWordIds: ["w5"] };
const BOX: Size = { width: 290, height: 516 };
/** While standing still: halfway through "wel", so there is a word before and after to judge. */
const REST = 0.85;

function StylePreview({ client, style, onMove }: { client: ClientWithCount; style: CaptionStyle; onMove: (position: CaptionStyle["position"]) => void }) {
  const videos = useVideos(client.id);
  const url = useFileUrl(videos.data?.find((v) => v.thumb_key)?.thumb_key ?? null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [guide, setGuide] = useState(false);
  const ready = useFont(style.font.family, style.font.weight);

  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.src = url;
    let stale = false;
    img.decode().then(() => !stale && setImage(img), () => {});
    return () => void (stale = true);
  }, [url]);

  const picture = useMemo((): Picture | null => image && { width: image.naturalWidth, height: image.naturalHeight, draw: (ctx, x, y, w, h) => ctx.drawImage(image, x, y, w, h) }, [image]);
  const scene = useMemo(() => buildScene({ words: WORDS, edit: EDIT, format: "9:16", style }), [style]);
  const still = useMemo(() => ({ ...scene, style: atRest(style) }), [scene, style]);

  useEffect(() => {
    const el = canvas.current!;
    const size: Size = { width: BOX.width * 2, height: BOX.height * 2 };
    if (el.width !== size.width) Object.assign(el, size);
    const ctx = el.getContext("2d", { alpha: false })!;
    if (!playing) return renderFrame(ctx, REST, still, picture, size, { captions: ready });
    const begin = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const time = Math.max(0, (now - begin) / 1000);
      if (time > LENGTH) return setPlaying(false);
      renderFrame(ctx, time, scene, picture, size, { captions: ready });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [scene, still, picture, ready, playing]);

  const drag = (e: Pointer<HTMLCanvasElement>) => {
    const hit = captionRect(new OffscreenCanvas(1, 1).getContext("2d")!, REST, still, BOX);
    const box = e.currentTarget.getBoundingClientRect();
    const [px, py] = [e.clientX - box.left, e.clientY - box.top];
    if (e.button !== 0 || !hit || px < hit.rect.x - 10 || px > hit.rect.x + hit.rect.width + 10 || py < hit.rect.y - 10 || py > hit.rect.y + hit.rect.height + 10) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setPlaying(false);
    const from = style.position;
    const move = (ev: globalThis.PointerEvent) => {
      const x = Math.min(0.95, Math.max(0.05, from.x + (ev.clientX - e.clientX) / box.width));
      const y = Math.min(0.97, Math.max(0.03, from.y + (ev.clientY - e.clientY) / box.height));
      const centred = Math.abs(x - 0.5) * box.width < 7;
      setGuide(centred);
      onMove({ x: centred ? 0.5 : Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      setGuide(false);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up, { once: true });
    target.addEventListener("pointercancel", up, { once: true });
  };

  return (
    // Stays in view next to the controls. Below 1180px the controls wrap underneath, where it would cover them.
    <div className="flex min-w-[290px] flex-1 flex-col items-center gap-3.5 py-2 min-[1180px]:sticky min-[1180px]:top-10">
      <div className="relative overflow-hidden rounded-[10px] bg-[linear-gradient(165deg,#5a4636,#2a2119_55%,#15110d)] shadow-[0_30px_80px_rgb(0_0_0/0.6)]" style={BOX}>
        <canvas ref={canvas} role="img" aria-label="Voorbeeld van de stijl. Sleep de caption om hem te verplaatsen." onPointerDown={drag} className="size-full cursor-grab touch-none active:cursor-grabbing" />
        {guide && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-accent" />}
      </div>
      <Button onClick={() => setPlaying(true)} disabled={playing}>
        <Play className="size-3! fill-current" strokeWidth={0} /> Animatie afspelen
      </Button>
    </div>
  );
}

/* ---------------------------------------------------------------- controls */

const WEIGHT: Record<number, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** Sizes read as pixels on a 1080 wide video, which is what people know from other tools. */
const pixels = (v: number) => String(Math.round(v * 1080));
type StyleClient = Pick<ClientWithCount, "id" | "workspace_id">;
const BLOCK = { color: "#4C8DFF", padding: 0.22, radius: 0.2 };

/** Everything you can set about a style. Also used in the editor, for one version. */
export function Controls({ client, style: s, set }: { client: StyleClient; style: CaptionStyle; set: (next: (style: CaptionStyle) => CaptionStyle) => void }) {
  const [open, setOpen] = useState<string>("Tekst");
  const patch = (p: Partial<CaptionStyle>) => set((d) => ({ ...d, ...p }));
  const section = (title: string, summary: string, color: string | null, body: ReactNode) => (
    <Section key={title} title={title} summary={summary} color={color} open={open === title} onToggle={() => setOpen(open === title ? "" : title)}>
      {body}
    </Section>
  );
  return (
    <>
      {section(
        "Tekst",
        s.font.family,
        null,
        <>
          <FontPicker client={client} font={s.font} onChange={(font) => patch({ font })} />
          <Slider label="Grootte" value={s.font.size} min={0.03} max={0.16} step={0.001} format={pixels} onChange={(size) => patch({ font: { ...s.font, size } })} />
          <Row label="Letters">
            <Segmented label="Letters" value={s.uppercase ? "caps" : "gewoon"} options={[{ value: "gewoon", label: "Ag", title: "Gewoon" }, { value: "caps", label: "AG", title: "Hoofdletters" }]} onChange={(v) => patch({ uppercase: v === "caps" })} />
          </Row>
          <Row label="Uitlijning">
            <Segmented
              label="Uitlijning"
              value={s.align}
              options={[
                { value: "left", label: <AlignLeft />, title: "Links" },
                { value: "center", label: <AlignCenter />, title: "Midden" },
                { value: "right", label: <AlignRight />, title: "Rechts" },
              ]}
              onChange={(align) => patch({ align })}
            />
          </Row>
          <Slider label="Regelafstand" value={s.lineHeight} min={0.9} max={1.8} step={0.01} format={(v) => v.toFixed(2).replace(".", ",")} onChange={(lineHeight) => patch({ lineHeight })} />
        </>,
      )}
      {section(
        "Kleur",
        s.stroke ? `omlijning ${pixels(s.stroke.width * s.font.size)}` : s.shadow ? "schaduw" : "",
        s.color,
        <>
          <ColorPicker label="Tekst" value={s.color} onChange={(color) => patch({ color })} />
          <Toggle label="Omlijning" on={!!s.stroke} onChange={(on) => patch({ stroke: on ? { color: "#000000", width: 0.07 } : null })}>
            {s.stroke && (
              <>
                <ColorPicker label="Kleur" value={s.stroke.color} onChange={(color) => patch({ stroke: { ...s.stroke!, color } })} />
                <Slider label="Dikte" value={s.stroke.width} min={0.01} max={0.2} step={0.005} format={(v) => pixels(v * s.font.size)} onChange={(width) => patch({ stroke: { ...s.stroke!, width } })} />
              </>
            )}
          </Toggle>
          <Toggle label="Schaduw" on={!!s.shadow} onChange={(on) => patch({ shadow: on ? { color: "#000000A6", blur: 0.3, offsetY: 0.06 } : null })}>
            {s.shadow && (
              <>
                <ColorPicker label="Kleur" alpha value={s.shadow.color} onChange={(color) => patch({ shadow: { ...s.shadow!, color } })} />
                <Slider label="Vervaging" value={s.shadow.blur} min={0} max={1} step={0.01} format={percent} onChange={(blur) => patch({ shadow: { ...s.shadow!, blur } })} />
                <Slider label="Afstand" value={s.shadow.offsetY} min={0} max={0.3} step={0.01} format={percent} onChange={(offsetY) => patch({ shadow: { ...s.shadow!, offsetY } })} />
              </>
            )}
          </Toggle>
        </>,
      )}
      {section(
        "Achtergrondblok",
        s.box ? "aan" : "uit",
        s.box?.color ?? "transparent",
        <Toggle label="Blok achter de caption" on={!!s.box} onChange={(on) => patch({ box: on ? DEFAULT_STYLE.box : null })}>
          {s.box && (
            <>
              <ColorPicker label="Kleur" alpha value={s.box.color} onChange={(color) => patch({ box: { ...s.box!, color } })} />
              <Slider label="Ruimte rondom" value={s.box.padding} min={0} max={1.2} step={0.01} format={percent} onChange={(padding) => patch({ box: { ...s.box!, padding } })} />
              <Slider label="Ronde hoeken" value={s.box.radius} min={0} max={1} step={0.01} format={percent} onChange={(radius) => patch({ box: { ...s.box!, radius } })} />
            </>
          )}
        </Toggle>,
      )}
      {section(
        "Active word",
        s.active ? (s.active.box ? "blok" : "kleur") : "uit",
        s.active ? (s.active.box?.color ?? s.active.color) : "transparent",
        <WordLook value={s.active} text={s.color} optional onChange={(active) => patch({ active })} />,
      )}
      {section("Accentwoorden", s.accent.box ? "blok" : "kleur", s.accent.box?.color ?? s.accent.color, <WordLook value={s.accent} text={s.color} onChange={(accent) => accent && patch({ accent })} />)}
      {section(
        "Future en past",
        s.future.opacity === s.past.opacity ? percent(s.future.opacity) : `${percent(s.future.opacity)} · ${percent(s.past.opacity)}`,
        s.future.color ?? s.past.color,
        <>
          <Tone label="Nog niet gezegd" value={s.future} text={s.color} onChange={(future) => patch({ future })} />
          <Tone label="Al gezegd" value={s.past} text={s.color} onChange={(past) => patch({ past })} />
          <p className="text-xs text-faint">Zet “Nog niet gezegd” op 0% om de caption woord voor woord te laten verschijnen.</p>
        </>,
      )}
      {section(
        "Opbouw",
        `max ${plural(s.layout.maxWords, "woord", "woorden")}`,
        null,
        <>
          <Slider label="Woorden per caption" value={s.layout.maxWords} min={1} max={12} step={1} onChange={(maxWords) => patch({ layout: { ...s.layout, maxWords } })} />
          <Slider label="Tekens per regel" value={s.layout.maxChars} min={6} max={42} step={1} onChange={(maxChars) => patch({ layout: { ...s.layout, maxChars } })} />
          <Slider label="Regels" value={s.layout.maxLines} min={1} max={4} step={1} onChange={(maxLines) => patch({ layout: { ...s.layout, maxLines } })} />
          <Toggle label="Nieuwe caption na een pauze" on={s.layout.breakOnPause} onChange={(breakOnPause) => patch({ layout: { ...s.layout, breakOnPause } })} />
        </>,
      )}
      {section(
        "Animatie",
        ANIMATIONS[s.animation.in].label.toLowerCase(),
        null,
        <>
          <Row label="Binnenkomst">
            <Select label="Binnenkomst" className="w-36" value={s.animation.in} options={(Object.keys(ANIMATIONS) as AnimationId[]).map((id) => ({ value: id, label: ANIMATIONS[id].label }))} onChange={(v) => patch({ animation: { ...s.animation, in: v } })} />
          </Row>
          {s.animation.in !== "none" && (
            <>
              <Segmented
                label="Per"
                value={s.animation.per}
                options={[
                  { value: "block", label: "Hele caption" },
                  { value: "line", label: "Regel" },
                  { value: "word", label: "Woord" },
                ]}
                onChange={(per) => patch({ animation: { ...s.animation, per } })}
              />
              <Slider label="Duur" value={s.animation.duration} min={0.05} max={0.6} step={0.01} format={(v) => `${v.toFixed(2).replace(".", ",")} s`} onChange={(duration) => patch({ animation: { ...s.animation, duration } })} />
            </>
          )}
          <Toggle label="Zacht uitfaden" on={s.animation.out === "fade"} onChange={(on) => patch({ animation: { ...s.animation, out: on ? "fade" : "none" } })} />
        </>,
      )}
      {section(
        "Positie",
        `${percent(s.position.y)} van boven`,
        null,
        <>
          <Slider label="Hoogte" value={s.position.y} min={0.05} max={0.95} step={0.005} format={percent} onChange={(y) => patch({ position: { ...s.position, y } })} />
          <Slider label="Van links naar rechts" value={s.position.x} min={0.05} max={0.95} step={0.005} format={percent} onChange={(x) => patch({ position: { ...s.position, x } })} />
          <p className="text-xs text-faint">Je kunt de caption ook in het voorbeeld verslepen.</p>
        </>,
      )}
      {section(
        "Voortgangsbalk",
        s.progressBar ? "aan" : "uit",
        s.progressBar?.color ?? "transparent",
        <Toggle label="Balk die meeloopt met de video" on={!!s.progressBar} onChange={(on) => patch({ progressBar: on ? { color: "#4C8DFF", height: 0.01, position: "bottom" } : null })}>
          {s.progressBar && (
            <>
              <ColorPicker label="Kleur" value={s.progressBar.color} onChange={(color) => patch({ progressBar: { ...s.progressBar!, color } })} />
              <Slider label="Dikte" value={s.progressBar.height} min={0.003} max={0.04} step={0.001} format={pixels} onChange={(height) => patch({ progressBar: { ...s.progressBar!, height } })} />
              <Segmented label="Plaats" value={s.progressBar.position} options={[{ value: "top", label: "Boven" }, { value: "bottom", label: "Onder" }]} onChange={(position) => patch({ progressBar: { ...s.progressBar!, position } })} />
            </>
          )}
        </Toggle>,
      )}
    </>
  );
}

function Section({ title, summary, color, open, onToggle, children }: { title: string; summary: string; color: string | null; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="border-b border-active">
      <h3>
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-11 w-full items-center gap-2.5 px-4 text-left hover:bg-raised">
          <span className="flex-1 font-semibold">{title}</span>
          {!open && color && <span aria-hidden className="size-3.5 rounded-[4px] border border-[#34343a]" style={{ background: color }} />}
          {!open && <span className="text-muted">{summary}</span>}
          <ChevronDown className={cn("size-3.5 text-faint transition-transform duration-200 ease-out", open && "rotate-180")} />
        </button>
      </h3>
      <div className="grid transition-[grid-template-rows] duration-200 ease-out" style={{ gridTemplateRows: open ? "1fr" : "0fr" }}>
        <div inert={!open} className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-3 px-4 pt-1 pb-4">{children}</div>
        </div>
      </div>
    </section>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-dim">{label}</span>
    {children}
  </div>
);
const Toggle = ({ label, on, onChange, children }: { label: string; on: boolean; onChange: (on: boolean) => void; children?: ReactNode }) => (
  <div className="flex flex-col gap-3">
    <label className="flex items-center justify-between gap-3 text-dim">
      {label}
      <Switch checked={on} onChange={onChange} label={label} />
    </label>
    {children}
  </div>
);

type Look = NonNullable<CaptionStyle["active"]>;
function WordLook({ value, text, optional, onChange }: { value: Look | null; text: string; optional?: boolean; onChange: (value: Look | null) => void }) {
  const kind = !value ? "uit" : value.box ? "blok" : "kleur";
  return (
    <>
      <Segmented
        label="Soort"
        value={kind}
        options={[...(optional ? [{ value: "uit" as const, label: "Uit" }] : []), { value: "kleur" as const, label: "Kleur" }, { value: "blok" as const, label: "Blok" }]}
        onChange={(k) => onChange(k === "uit" ? null : k === "blok" ? { color: value?.color ?? text, box: value?.box ?? BLOCK } : { color: value?.box ? value.box.color.slice(0, 7) : (value?.color ?? "#4C8DFF"), box: null })}
      />
      {value && <ColorPicker label="Tekst" value={value.color} onChange={(color) => onChange({ ...value, color })} />}
      {value?.box && (
        <>
          <ColorPicker label="Blok" alpha value={value.box.color} onChange={(color) => onChange({ ...value, box: { ...value.box!, color } })} />
          <Slider label="Ruimte rondom" value={value.box.padding} min={0} max={0.6} step={0.01} format={percent} onChange={(padding) => onChange({ ...value, box: { ...value.box!, padding } })} />
          <Slider label="Ronde hoeken" value={value.box.radius} min={0} max={0.7} step={0.01} format={percent} onChange={(radius) => onChange({ ...value, box: { ...value.box!, radius } })} />
        </>
      )}
    </>
  );
}

function Tone({ label, value, text, onChange }: { label: string; value: CaptionStyle["future"]; text: string; onChange: (value: CaptionStyle["future"]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Slider label={label} value={value.opacity} min={0} max={1} step={0.05} format={percent} onChange={(opacity) => onChange({ ...value, opacity })} />
      <Toggle label="Eigen kleur" on={!!value.color} onChange={(on) => onChange({ ...value, color: on ? text : null })}>
        {value.color && <ColorPicker label="Kleur" value={value.color} onChange={(color) => onChange({ ...value, color })} />}
      </Toggle>
    </div>
  );
}

function FontPicker({ client, font, onChange }: { client: StyleClient; font: CaptionStyle["font"]; onChange: (font: CaptionStyle["font"]) => void }) {
  const families = useFontFamilies(client.id);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const family = families.find((f) => f.family === font.family);
  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const added = await addCustomFont(client.id, file); // first here: a broken file must not end up in the library
      await addMedia(client, file);
      onChange({ ...font, family: added, weight: 400 });
    } catch (error) {
      toast.error(error instanceof DOMException ? `“${file.name}” is geen werkend font.` : error);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Select
          label="Font"
          value={font.family}
          options={[...families].sort((a, b) => Number(!!b.clientId) - Number(!!a.clientId) || a.label.localeCompare(b.label)).map((f) => ({ value: f.family, label: f.label, hint: f.clientId ? "eigen" : undefined }))}
          onChange={(name) => onChange({ ...font, family: name, weight: nearestWeight(name, font.weight) })}
        />
        <Select label="Dikte" value={String(nearestWeight(font.family, font.weight))} options={(family?.weights ?? [font.weight]).map((w) => ({ value: String(w), label: WEIGHT[w] ?? String(w) }))} onChange={(w) => onChange({ ...font, weight: Number(w) })} />
      </div>
      <input ref={input} type="file" hidden accept=".ttf,.otf,.woff,.woff2" onChange={(e) => void add(e.target.files?.[0])} />
      <Button size="sm" variant="ghost" loading={busy} onClick={() => input.current?.click()} className="-mt-1 self-start rounded-lg px-2">
        {!busy && <Upload className="size-3.5!" />} Eigen font uploaden
      </Button>
    </>
  );
}
