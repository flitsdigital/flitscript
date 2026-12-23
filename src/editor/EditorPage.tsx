import { useQuery } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, CloudAlert, Copy, History as HistoryIcon, Keyboard, Pencil, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTitle } from "../app/title";
import { useSession, useWorkspaceOf } from "../app/session";
import { ago } from "../app/format";
import { toMessage } from "../data/db";
import { fileUrl, freshFileUrl } from "../data/files";
import { useStyles, type Style } from "../data/queries";
import { DEFAULT_STYLE } from "../engine/presets";
import { copyWords, cutRange, cutWords, hideWords, pasteAt, setSegments, showWords, versionStyle } from "../engine/edits";
import { historyReducer, initHistory, type HistoryAction } from "../engine/history";
import { buildScene } from "../engine/scene";
import { extractRange, removeSegment, splitAt } from "../engine/timeline";
import type { EditorDoc, Segment } from "../engine/types";
import { ExportDialog } from "../export/ExportDialog";
import { loadClientFonts, useFont, withKnownFont } from "../fonts/client-fonts";
import type { VideoMeta } from "../media/probe";
import { cn } from "../ui/cn";
import { Avatar, Button, Dialog, Empty, IconButton, Kbd, Menu, Popover, Spinner, type MenuItem } from "../ui/kit";
import { toast } from "../ui/toast";
import { EditorContext, selectedIds, useEditor, type Editor, type Selection } from "./context";
import { Player } from "./player";
import { Project, type Version } from "./project";
import { Script } from "./Script";
import { Stage } from "./Stage";
import { StylePanel } from "./StylePanel";
import { ExportStatus } from "../export/ExportStatus";
import { Timeline } from "./Timeline";

export function EditorPage() {
  const { videoId } = useParams({ from: "/video/$videoId" });
  const project = useQuery({
    queryKey: ["project", videoId],
    // Fonts first: a caption must never show up in the wrong one.
    queryFn: async () => {
      const loaded = await Project.load(videoId);
      await loadClientFonts(loaded.state.client.id);
      return loaded;
    },
    // Always fresh on opening, and never swapped under someone who is editing.
    staleTime: Infinity,
    gcTime: 0,
    structuralSharing: false,
  });
  if (project.error)
    return (
      <div className="flex h-full items-center justify-center">
        <Empty title="De video kon niet worden geopend" action={<Button onClick={() => void project.refetch()}>Opnieuw proberen</Button>}>
          {toMessage(project.error)}
        </Empty>
      </div>
    );
  if (!project.data) return <EditorSkeleton />;
  // A new key per load: undo history kept from before a reload would be saved over what was just loaded.
  return <OpenProject key={`${videoId} ${project.dataUpdatedAt}`} project={project.data} reload={() => void project.refetch()} />;
}

const PANEL = "rounded-[14px] border border-line bg-[#141416]";
function EditorSkeleton() {
  return (
    <div aria-busy aria-label="Video openen" className="flex h-full flex-col gap-2 px-2 pb-2">
      <div className="h-[52px]" />
      <div className="flex min-h-0 flex-1 gap-2">
        <div className={cn(PANEL, "w-[clamp(300px,27vw,420px)]")} />
        <div className={cn(PANEL, "flex flex-1 items-center justify-center bg-well")}>
          <Spinner className="size-5" />
        </div>
        <div className={cn(PANEL, "w-[250px]")} />
      </div>
      <div className={cn(PANEL, "h-[190px]")} />
    </div>
  );
}

function OpenProject({ project, reload }: { project: Project; reload: () => void }) {
  const state = useSyncExternalStore(project.subscribe, project.getState);
  useWorkspaceOf(state.video.workspace_id);
  useTitle(state.video.title);
  const { versie } = useSearch({ from: "/video/$videoId" });
  const styles = useStyles(state.client.id);
  const version = state.versions.find((v) => v.id === versie) ?? state.versions[0];

  // One player for all versions: switching keeps what was already loaded.
  const [player, setPlayer] = useState<Player | null>(null);
  useEffect(() => {
    const p = new Player();
    setPlayer(p);
    return () => p.dispose();
  }, []);
  const clips = state.clips;
  useEffect(() => {
    player?.setClips(clips.flatMap((c) => (c.proxy_key ? [{ id: c.id, key: c.proxy_key, size: c.proxy_size, fps: (c.meta as unknown as VideoMeta).timing.averageFps || 25, url: (fresh: boolean) => (fresh ? freshFileUrl : fileUrl)(c.proxy_key!) }] : [])));
  }, [player, clips]);

  // Leaving waits for the last save; closing the tab warns when it isn't done.
  useBlocker({
    shouldBlockFn: async ({ current, next }) => {
      if (current.pathname === next.pathname) return false;
      await project.flush();
      return project.unsaved && !confirm("Je laatste wijzigingen zijn nog niet opgeslagen. Toch weggaan?");
    },
    enableBeforeUnload: () => {
      void project.flush();
      return project.unsaved;
    },
  });
  useEffect(() => () => void project.flush(), [project]);

  if (!version)
    return (
      <div className="flex h-full items-center justify-center">
        <Empty title="Deze video heeft geen versies" />
      </div>
    );
  if (!player || !styles.data) return <EditorSkeleton />;
  return <VersionEditor key={version.id} project={project} version={version} player={player} styles={styles.data} reload={reload} />;
}

// Kept outside the component, so you can copy in one version and paste in another.
let clipboard: { video: string; pieces: Segment[] } | null = null;

function VersionEditor({ project, version, player, styles, reload }: { project: Project; version: Version; player: Player; styles: Style[]; reload: () => void }) {
  const state = project.state;
  const [history, dispatch] = useReducer(historyReducer<EditorDoc>, null, () =>
    initHistory<EditorDoc>({ words: state.words, edit: version.edit, format: version.format, styleId: version.styleId, linkCuts: version.linkCuts }),
  );
  const doc = history.present;
  const config = (styles.find((s) => s.id === doc.styleId) ?? styles.find((s) => s.id === state.client.default_style_id))?.config ?? DEFAULT_STYLE;
  const { words, edit, format } = doc;
  const style = useMemo(() => withKnownFont(versionStyle(config, edit)), [config, edit.style]);
  const scene = useMemo(() => buildScene({ words, edit, format, style }), [words, edit, format, style]);
  const fontReady = useFont(style.font.family, style.font.weight);
  const [selection, setSelection] = useState<Selection>(null);
  const [exporting, setExporting] = useState(false);
  const [canPaste, setCanPaste] = useState(clipboard?.video === state.video.id);

  useEffect(() => project.setDoc(version.id, doc), [project, version.id, doc]);

  // The playhead moves in the same breath as the cut that asked for it.
  const seekNext = useRef<number | null>(null);
  useLayoutEffect(() => {
    player.setSegments(edit.segments);
  }, [player, edit.segments]);
  useLayoutEffect(() => {
    if (seekNext.current === null) return;
    player.seek(seekNext.current);
    seekNext.current = null;
  }, [player, doc]);

  // A selection that points past the end after an undo or cut is gone.
  const valid = selection?.kind === "words" ? selection.to < scene.words.length : selection?.kind === "segment" ? scene.segments.some((s) => s.id === selection.id) : true;
  const current = valid ? selection : null;

  const change = useCallback<Editor["change"]>((next, { gesture, seek } = {}) => {
    if (seek !== undefined) seekNext.current = seek;
    dispatch({ type: "change", next, gesture } satisfies HistoryAction<EditorDoc>);
  }, []);

  const editor = useMemo((): Editor => {
    const range = current?.kind === "words" ? current : null;
    const segment = current?.kind === "segment" ? scene.segments.find((s) => s.id === current.id) : undefined;
    const store = (pieces: Segment[]) => {
      if (!pieces.length) return;
      clipboard = { video: project.state.video.id, pieces };
      setCanPaste(true);
    };
    const copy = () => {
      if (range) {
        void navigator.clipboard?.writeText(scene.words.slice(range.from, range.to + 1).map((w) => w.text).join(" ")).catch(() => {});
        if (doc.linkCuts) store(copyWords(doc, scene.words, range.from, range.to));
      } else if (segment) store(extractRange(doc.edit.segments, segment.at, segment.end));
    };
    const removeSelection = () => {
      if (segment) {
        if (scene.segments.length < 2) return toast.info("Dit is het enige stuk video in deze versie.");
        setSelection(null);
        change((d) => setSegments(d, removeSegment(d.edit.segments, segment.id)), { seek: segment.at });
      } else if (range && doc.linkCuts) {
        const { from } = cutRange(scene.words, range.from, range.to);
        const next = cutWords(doc, scene.words, range.from, range.to);
        if (next === doc) return toast.info("Er moet iets van de video overblijven.");
        setSelection(null);
        change(() => next, { seek: from });
      } else if (range) {
        const ids = selectedIds(scene, range);
        const hidden = ids.every((id) => doc.edit.hiddenWordIds.includes(id));
        change((d) => (hidden ? showWords : hideWords)(d, ids));
      }
    };
    return {
      project,
      state,
      version,
      doc,
      scene,
      styles,
      fontReady,
      player,
      change,
      undo: () => dispatch({ type: "undo" }),
      redo: () => dispatch({ type: "redo" }),
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      selection: current,
      select: setSelection,
      removeSelection,
      split: () => change((d) => setSegments(d, splitAt(d.edit.segments, player.time))),
      copy,
      cut: () => {
        if (range && !doc.linkCuts) return toast.info("Zet “Video meeknippen” aan om tekst te knippen.");
        copy();
        removeSelection();
      },
      paste: () => {
        if (clipboard?.video !== project.state.video.id) return;
        const { pieces } = clipboard;
        // Pasting goes after what is selected, like in a text editor; else at the playhead.
        const at = range ? cutRange(scene.words, range.from, range.to).to : segment ? segment.end : player.time;
        change((d) => pasteAt(d, at, pieces), { seek: at });
      },
      canPaste,
    };
  }, [project, state, version, doc, scene, styles, fontReady, player, change, history.past.length, history.future.length, current, canPaste]);

  useShortcuts(editor, exporting);

  return (
    <EditorContext value={editor}>
      <div className="flex h-full min-w-[1000px] flex-col gap-2 px-2 pb-2">
        <TopBar onExport={() => (player.pause(), setExporting(true))} />
        <div className="flex min-h-0 flex-1 gap-2">
          <section aria-label="Script" className={cn(PANEL, "flex w-[clamp(300px,27vw,420px)] shrink-0 flex-col overflow-hidden")}>
            <Script />
          </section>
          <section aria-label="Preview" className={cn(PANEL, "relative min-w-0 flex-1 bg-well")}>
            <Stage />
          </section>
          <aside aria-label="Caption style" className={cn(PANEL, "flex shrink-0 flex-col overflow-hidden")}>
            <StylePanel />
          </aside>
        </div>
        <section aria-label="Tijdlijn" className={cn(PANEL, "shrink-0 overflow-hidden")}>
          <Timeline />
        </section>
      </div>
      {exporting && <ExportDialog project={project} versionId={version.id} onClose={() => setExporting(false)} />}
      <ConflictDialog reload={reload} />
    </EditorContext>
  );
}

/* ---------------------------------------------------------------- shortcuts */

const SHORTCUTS: [string, string][] = [
  ["Spatie", "Afspelen of pauzeren"],
  ["J · K · L", "2 seconden terug · pauze · afspelen"],
  ["← · →", "Eén frame terug of verder"],
  ["S", "Video splitsen op de afspeelpositie"],
  ["Delete", "Selectie verbergen, of knippen als “Video meeknippen” aan staat"],
  ["Enter", "Geselecteerd woord verbeteren"],
  ["⌘Z · ⇧⌘Z", "Ongedaan maken · opnieuw"],
  ["⌘X · ⌘C · ⌘V", "Knippen · kopiëren · plakken"],
  ["⌘F", "Zoeken en vervangen in het script"],
  ["⌘K", "Zoeken in de hele werkruimte"],
];

function useShortcuts(editor: Editor, disabled: boolean) {
  const latest = useRef(editor);
  useLayoutEffect(() => {
    latest.current = editor;
  });
  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || target.closest("input:not([type=range]), textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      const ed = latest.current;
      const { player } = ed;
      const run = (action: () => void) => {
        e.preventDefault();
        action();
      };
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (e.altKey) return;
        if (key === "z") run(e.shiftKey ? ed.redo : ed.undo);
        else if (key === "y") run(ed.redo);
        else if (key === "x" && ed.selection) run(ed.cut);
        else if (key === "c" && ed.selection) run(ed.copy);
        else if (key === "v" && ed.canPaste) run(ed.paste);
        else if (key === "a") run(() => ed.scene.words.length && ed.select({ kind: "words", from: 0, to: ed.scene.words.length - 1 }));
        return;
      }
      if (e.altKey) return;
      if (key === " ") {
        // Space on a focused button would press it as well.
        target.blur?.();
        run(player.toggle);
      } else if (key === "k") run(player.pause);
      else if (key === "l") run(() => (player.playing ? player.seek(player.time + 2) : player.play()));
      else if (key === "j") run(() => player.seek(player.time - 2));
      else if (key === "s") run(ed.split);
      else if (key === "arrowleft" || key === "arrowright") {
        if (target.closest("[role=tablist], [role=radiogroup], input")) return;
        run(() => player.step(key === "arrowleft" ? -1 : 1));
      } else if (key === "delete" || key === "backspace") run(ed.removeSelection);
      else if (key === "escape") ed.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled]);
}

/* ---------------------------------------------------------------- top bar */

function TopBar({ onExport }: { onExport: () => void }) {
  const { state, project, canUndo, canRedo, undo, redo } = useEditor();
  const { name } = useSession();
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 px-1.5">
      <Link to="/klant/$clientId" params={{ clientId: state.client.id }} search={{ tab: "videos" }} className="press flex h-8 max-w-44 items-center gap-1 rounded-lg pr-2 pl-1 text-muted hover:text-ink">
        <ChevronLeft className="size-4 shrink-0" />
        <span className="truncate">{state.client.name}</span>
      </Link>
      <span className="text-[#3a3a40]">/</span>
      <Editable key={state.video.title} value={state.video.title} label="Titel van de video" onSave={(title) => project.renameVideo(title)} className="max-w-60 font-semibold" />
      <VersionTabs />
      <div className="flex-1" />
      <SaveNotice />
      <ExportStatus />
      <div className="flex items-center">
        <IconButton label="Ongedaan maken" keys="⌘Z" disabled={!canUndo} onClick={undo}>
          <Undo2 />
        </IconButton>
        <IconButton label="Opnieuw" keys="⇧⌘Z" disabled={!canRedo} onClick={redo}>
          <Redo2 />
        </IconButton>
        <HistoryMenu />
        <Popover
          align="end"
          className="w-[430px] p-4"
          trigger={
            <button type="button" aria-label="Sneltoetsen" title="Sneltoetsen" className="press inline-flex size-8 items-center justify-center rounded-lg text-dim hover:bg-active hover:text-ink [&_svg]:size-4">
              <Keyboard />
            </button>
          }
        >
          <h2 className="pb-2 font-semibold">Sneltoetsen</h2>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="contents">
                <dt>
                  <Kbd>{keys}</Kbd>
                </dt>
                <dd className="text-dim">{what}</dd>
              </div>
            ))}
          </dl>
        </Popover>
      </div>
      <Avatar name={name} size={30} />
      <Button variant="primary" onClick={onExport}>
        Exporteren
      </Button>
    </header>
  );
}

/** Text that turns into a field on double-click. */
function Editable({ value, label, onSave, className, editing: startEditing = false, onDone }: { value: string; label: string; onSave: (value: string) => Promise<void>; className?: string; editing?: boolean; onDone?: () => void }) {
  const [editing, setEditing] = useState(startEditing);
  const stop = () => {
    setEditing(false);
    onDone?.();
  };
  if (!editing)
    return (
      <span className={cn("cursor-default truncate", className)} title="Dubbelklik om te hernoemen" onDoubleClick={() => setEditing(true)}>
        {value}
      </span>
    );
  return (
    <input
      autoFocus
      aria-label={label}
      defaultValue={value}
      maxLength={80}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.target.value.trim();
        if (next && next !== value) onSave(next).catch(toast.error);
        stop();
      }}
      className={cn("[field-sizing:content] min-w-16 rounded-md bg-well px-1.5 py-0.5 ring-1 ring-accent outline-none", className)}
    />
  );
}

function VersionTabs() {
  const { project, state, version } = useEditor();
  const navigate = useNavigate();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Version | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = (id: string) => void navigate({ to: "/video/$videoId", params: { videoId: state.video.id }, search: { versie: id }, replace: true });

  const copy = async (id: string) => {
    setBusy(true);
    try {
      const made = await project.copyVersion(id);
      open(made.id);
      renameNext = made.id;
    } catch (error) {
      toast.error(error);
    } finally {
      setBusy(false);
    }
  };
  // A copy opens in a new editor; its tab starts in rename mode there.
  useEffect(() => {
    if (renameNext !== version.id) return;
    setRenaming(renameNext);
    renameNext = null;
  }, [version.id]);
  useEffect(() => {
    // Braces matter: Chrome returns a promise here, which React would take for a clean-up function.
    void list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [version.id]);

  return (
    <div className="ml-2 flex min-w-0 items-center gap-0.5 rounded-[10px] border border-line bg-[#141416] p-[3px]">
      <div ref={list} role="tablist" aria-label="Versies" className="flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {state.versions.map((v) => {
          const active = v.id === version.id;
          const items: MenuItem[] = [
            { label: "Naam wijzigen", icon: <Pencil />, onSelect: () => setTimeout(() => setRenaming(v.id), 50) },
            { label: "Dupliceren", icon: <Copy />, onSelect: () => void copy(v.id) },
            "-",
            { label: "Verwijderen", icon: <Trash2 />, danger: true, disabled: state.versions.length < 2, onSelect: () => setDeleting(v) },
          ];
          const tab = (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => !active && open(v.id)}
              onDoubleClick={() => setRenaming(v.id)}
              className="press flex h-7 max-w-44 shrink-0 items-center rounded-[7px] px-3 text-[13px] font-medium whitespace-nowrap text-muted hover:text-ink aria-selected:bg-press aria-selected:text-white"
            >
              <span className="truncate">{v.name}</span>
              {active && <ChevronDown className="ml-1 size-3 shrink-0 text-muted" />}
            </button>
          );
          if (renaming === v.id)
            return (
              <span key={v.id} className="flex h-7 items-center rounded-[7px] bg-press px-1.5 text-[13px] font-medium">
                <Editable editing value={v.name} label="Naam van de versie" onSave={(name) => project.renameVersion(v.id, name)} onDone={() => setRenaming(null)} />
              </span>
            );
          return active ? <Menu key={v.id} align="start" trigger={tab} items={items} /> : tab;
        })}
      </div>
      <IconButton label="Nieuwe versie als kopie" disabled={busy} onClick={() => void copy(version.id)} className="size-7 rounded-[7px]">
        <Plus />
      </IconButton>
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`“${deleting?.name}” verwijderen?`}
        description="De versie, de geschiedenis en de exports ervan verdwijnen. De video en je andere versies blijven staan."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Annuleren
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const { id } = deleting!;
                setDeleting(null);
                if (id === version.id) open(state.versions.find((v) => v.id !== id)!.id);
                project.deleteVersion(id).catch(toast.error);
              }}
            >
              Verwijderen
            </Button>
          </>
        }
      />
    </div>
  );
}
let renameNext: string | null = null;

/** Saving is silent; only trouble shows. */
function SaveNotice() {
  const { state, project } = useEditor();
  if (state.save !== "failed") return null;
  return (
    <button type="button" onClick={() => void project.flush()} className="enter press flex h-8 items-center gap-2 rounded-full bg-bad-bg px-3 text-[13px] text-bad">
      <CloudAlert className="size-4" /> Niet opgeslagen. Opnieuw proberen
    </button>
  );
}

function ConflictDialog({ reload }: { reload: () => void }) {
  const { state, project, version } = useEditor();
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const finish = async (keep: boolean) => {
    setBusy(true);
    try {
      if (keep) {
        const copy = await project.copyUnsaved(version.id);
        await navigate({ to: "/video/$videoId", params: { videoId: state.video.id }, search: { versie: copy.id }, replace: true });
      }
      reload();
    } catch (error) {
      toast.error(error);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={state.save === "conflict"}
      onClose={() => {}}
      title="Deze video is ergens anders aangepast"
      description="Een collega, of jij in een ander tabblad, heeft intussen iets opgeslagen. Je laatste wijzigingen hier zijn nog niet bewaard. Een kopie houdt je knippen en opmaak, maar niet de woorden die je net verbeterde."
      footer={
        <>
          <Button disabled={busy} onClick={() => void finish(false)}>
            Nieuwste laden
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void finish(true)}>
            Mijn versie als kopie bewaren
          </Button>
        </>
      }
    />
  );
}

function HistoryMenu() {
  const { project, version, change, styles } = useEditor();
  const [open, setOpen] = useState(false);
  const history = useQuery({ queryKey: ["history", version.id], queryFn: () => project.history(version.id), enabled: open, staleTime: 0 });
  let body: ReactNode;
  if (history.isPending) body = <Spinner className="mx-auto my-6" />;
  else if (!history.data?.length) body = <p className="px-2.5 pb-2 text-muted">Zodra je iets wijzigt, bewaren we hier hoe het was. Zo kun je altijd terug.</p>;
  else
    body = (
      <ul className="scroll max-h-80">
        {history.data.map((s) => (
          <li key={s.id} className="group flex h-11 items-center gap-3 rounded-lg px-2.5 hover:bg-press">
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="font-medium">{new Date(s.at).toLocaleString("nl-NL", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              <span className="truncate text-xs text-muted">
                {ago(s.at)}
                {s.by && ` · ${s.by}`}
              </span>
            </span>
            <Button
              size="sm"
              onClick={() => {
                change((d) => ({ ...d, edit: s.edit, format: s.format, styleId: styles.some((x) => x.id === s.styleId) ? s.styleId : d.styleId }));
                setOpen(false);
                toast.success("Teruggezet. Met ⌘Z maak je dit ongedaan.");
              }}
            >
              Terugzetten
            </Button>
          </li>
        ))}
      </ul>
    );
  return (
    <Popover
      align="end"
      open={open}
      onOpenChange={setOpen}
      className="w-80 p-1.5"
      trigger={
        <button type="button" aria-label="Versiegeschiedenis" title="Versiegeschiedenis" className="press inline-flex size-8 items-center justify-center rounded-lg text-dim hover:bg-active hover:text-ink [&_svg]:size-4">
          <HistoryIcon />
        </button>
      }
    >
      <h2 className="px-2.5 pt-1.5 pb-2 font-semibold">Geschiedenis van “{version.name}”</h2>
      {body}
    </Popover>
  );
}
