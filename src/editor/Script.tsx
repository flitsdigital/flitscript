import { useSearch } from "@tanstack/react-router";
import { AudioLines, ChevronDown, ChevronUp, Ellipsis, Link2, Pencil, Search, Smile, SplitSquareHorizontal, X } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer, type RefObject } from "react";
import { addTerms } from "../data/queries";
import type { TimedWord } from "../engine/blocks";
import { alignWord, correctRun, correctWords, findMatches, paragraphs, replaceMatch, sameWords, setEmoji, setWordText, splitBlock, toggleAccent, type Match } from "../engine/edits";
import { cn } from "../ui/cn";
import { Field, FormDialog, IconButton, Input, Menu, Popover, Switch, Tip } from "../ui/kit";
import { toast } from "../ui/toast";
import { selectedIds, useEditor, usePlayer } from "./context";
import { loadStrip } from "./strips";

export function Script() {
  const ed = useEditor();
  const { scene, doc, player, selection, select, change } = ed;
  const { zoek } = useSearch({ from: "/video/$videoId" });
  const [searching, setSearching] = useState(!!zoek);
  const [query, setQuery] = useState(zoek ?? "");
  const [hit, setHit] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);

  const words = scene.words;
  const parts = useMemo(() => paragraphs(words), [words]);
  const matches = useMemo(() => (searching ? findMatches(words, query) : []), [words, query, searching]);
  const match = matches[Math.min(hit, matches.length - 1)];
  const found = useMemo(() => new Set(matches.flatMap((m) => Array.from({ length: m.to - m.from + 1 }, (_, i) => m.from + i))), [matches]);
  const hidden = useMemo(() => new Set(doc.edit.hiddenWordIds), [doc.edit.hiddenWordIds]);
  const accents = useMemo(() => new Set(doc.edit.accentWordIds), [doc.edit.accentWordIds]);
  const range = selection?.kind === "words" ? selection : null;
  const playing = usePlayer(player, (p) => p.playing);

  useSpoken(text, scroller, words, dragging || !!editing);

  const goTo = useCallback(
    (m: Match | undefined) => {
      if (!m) return;
      const word = words[m.from];
      if (word) player.seek(word.start);
      text.current?.querySelector(`[data-i="${m.from}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    [player, words],
  );
  // Coming from search over the whole workspace: straight to where it is said.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !zoek) return;
    arrived.current = true;
    goTo(matches[0]);
  }, [zoek, matches, goTo]);

  const openSearch = useCallback(() => {
    setSearching(true);
    requestAnimationFrame(() => document.getElementById("script-search")?.focus());
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openSearch();
      }
      if (e.key === "Enter" && range && !(e.target as HTMLElement).closest("input, textarea, button, [role=dialog], [role=menu]")) {
        e.preventDefault();
        setEditing(words[range.from]!.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSearch, range, words]);

  /* Selecting works on whole words: press, drag, release. A click without dragging also moves the playhead. */
  const indexAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-i]");
    return el && text.current?.contains(el) ? Number(el.dataset.i) : null;
  };
  const onPointerDown = (e: Pointer) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("input, button, [role=toolbar]")) return;
    const index = indexAt(e.clientX, e.clientY);
    (document.activeElement as HTMLElement | null)?.blur();
    if (index === null) return select(null);
    if (e.shiftKey && range) return select({ kind: "words", from: Math.min(range.from, index), to: Math.max(range.to, index) });
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    let last = index;
    const target = e.currentTarget;
    const move = (ev: globalThis.PointerEvent) => {
      const now = indexAt(ev.clientX, ev.clientY);
      if (now === null || now === last) return;
      last = now;
      select({ kind: "words", from: Math.min(index, now), to: Math.max(index, now) });
    };
    const up = () => {
      target.removeEventListener("pointermove", move as EventListener);
      setDragging(false);
      if (last === index) {
        select({ kind: "words", from: index, to: index });
        player.seek(words[index]!.start);
      }
    };
    target.addEventListener("pointermove", move as EventListener);
    target.addEventListener("pointerup", up, { once: true });
    target.addEventListener("pointercancel", up, { once: true });
  };

  const commit = useCallback(
    (id: string, value: string | null) => {
      setEditing(null);
      if (value !== null) change((d) => setWordText(d, id, value));
    },
    [change],
  );

  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-1.5 pr-3 pl-5">
        <h2 className="flex-1 text-[13px] font-semibold">Script</h2>
        <IconButton label="Zoeken en vervangen" keys="⌘F" active={searching} onClick={() => (searching ? setSearching(false) : openSearch())}>
          <Search />
        </IconButton>
        <Tip label={doc.linkCuts ? "Aan: tekst weghalen knipt ook de video" : "Uit: tekst weghalen verbergt alleen de caption"}>
          <button
            type="button"
            aria-pressed={doc.linkCuts}
            onClick={() => change((d) => ({ ...d, linkCuts: !d.linkCuts }))}
            className="press flex h-8 items-center gap-1.5 rounded-lg border border-[#26262a] px-2.5 text-[12.5px] font-medium text-dim hover:text-ink aria-pressed:border-accent-line aria-pressed:bg-accent-bg aria-pressed:text-accent-ink"
          >
            <Link2 className="size-3.5" />
            Video meeknippen
          </button>
        </Tip>
      </div>
      {searching && (
        <SearchBar
          query={query}
          onQuery={(q) => {
            setQuery(q);
            setHit(0);
          }}
          matches={matches}
          index={Math.min(hit, matches.length - 1)}
          onIndex={(i) => {
            setHit(i);
            goTo(matches[i]);
          }}
          onClose={() => setSearching(false)}
        />
      )}
      <div ref={scroller} onPointerDown={onPointerDown} className="scroll min-h-0 flex-1 select-none">
        {words.length === 0 ? (
          <p className="px-6 py-10 text-center text-muted">In deze video wordt niets gezegd. Je kunt hem gewoon knippen en exporteren.</p>
        ) : (
          <div ref={text} className="relative flex flex-col gap-[22px] px-6 pt-3 pb-16 text-[17px] leading-[1.85] text-soft">
            {parts.map(({ from, to }) => (
              <Paragraph
                key={words[from]!.key}
                {...{ words, from, to, hidden, accents, found, onEdit: setEditing, onCommit: commit }}
                emojis={doc.edit.emojis}
                editing={editing && words.slice(from, to + 1).some((w) => w.key === editing) ? editing : null}
                selFrom={range ? clip(range.from, from, to + 1) : -1}
                selTo={range ? clip(range.to, from - 1, to) : -2}
                matchFrom={match ? clip(match.from, from, to + 1) : -1}
                matchTo={match ? clip(match.to, from - 1, to) : -2}
              />
            ))}
            {range && !dragging && !editing && !playing && <WordMenu key={`${range.from}-${range.to}`} container={text} onEdit={() => setEditing(words[range.from]!.key)} />}
          </div>
        )}
      </div>
    </>
  );
}
const clip = (x: number, min: number, max: number) => Math.min(Math.max(x, min), max);

/* ---------------------------------------------------------------- the text */

type ParagraphProps = {
  words: readonly TimedWord[];
  from: number;
  to: number;
  hidden: ReadonlySet<string>;
  accents: ReadonlySet<string>;
  emojis: Record<string, string>;
  selFrom: number;
  selTo: number;
  /** Every word the search finds; the match is the one it is at now. */
  found: ReadonlySet<number>;
  matchFrom: number;
  matchTo: number;
  editing: string | null;
  onEdit: (key: string) => void;
  onCommit: (id: string, value: string | null) => void;
};
const Paragraph = memo(function Paragraph({ words, from, to, hidden, accents, emojis, selFrom, selTo, found, matchFrom, matchTo, editing, onEdit, onCommit }: ParagraphProps) {
  const out = [];
  for (let i = from; i <= to; i++) {
    const w = words[i]!;
    if (editing === w.key) {
      out.push(<WordInput key={w.key} text={w.text} onDone={(value) => onCommit(w.id, value)} />, " ");
      continue;
    }
    const isHidden = hidden.has(w.id);
    const selected = i >= selFrom && i <= selTo;
    out.push(
      <span
        key={w.key}
        data-i={i}
        onDoubleClick={() => onEdit(w.key)}
        title={w.word.correctedFrom ? `Verstaan als “${w.word.correctedFrom}”` : undefined}
        className={cn(
          "rounded-[4px] px-[3px] py-px transition-colors duration-100 data-[spoken=true]:bg-accent-line data-[spoken=true]:text-white",
          isHidden && "text-[#6a6a72] line-through",
          accents.has(w.id) && "font-semibold text-accent-ink",
          w.word.correctedFrom && "underline decoration-accent decoration-dashed decoration-[1.5px] underline-offset-[5px]",
          found.has(i) && (i >= matchFrom && i <= matchTo ? "bg-warn/35 text-ink" : "bg-warn/15"),
          selected ? "bg-accent/30 text-white" : "hover:bg-active",
          selected && i > selFrom && "rounded-l-none",
          selected && i < selTo && "rounded-r-none",
        )}
      >
        {w.text}
        {emojis[w.id] && ` ${emojis[w.id]}`}
      </span>,
      // The space in between belongs to the selection too, so it reads as one stretch.
      selected && i < selTo ? (
        <span key={`${w.key}+`} className="bg-accent/30 py-px">
          {" "}
        </span>
      ) : (
        " "
      ),
    );
  }
  return <p className="-mx-[3px] [word-spacing:-0.22em]">{out}</p>;
});

function WordInput({ text, onDone }: { text: string; onDone: (value: string | null) => void }) {
  const canceled = useRef(false);
  return (
    <input
      autoFocus
      aria-label="Woord verbeteren"
      defaultValue={text}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Escape") canceled.current = true;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      onBlur={(e) => onDone(canceled.current ? null : e.target.value)}
      className="[field-sizing:content] min-w-8 rounded-[4px] bg-well px-[3px] text-white ring-1 ring-accent outline-none"
    />
  );
}

/** Marks the word being spoken and keeps it in view. Straight on the elements: rendering the whole text per word is too slow. */
function useSpoken(text: RefObject<HTMLDivElement | null>, scroller: RefObject<HTMLDivElement | null>, words: readonly TimedWord[], busy: boolean) {
  const { player } = useEditor();
  const shown = useRef<HTMLElement | null>(null);
  const scrolled = useRef(0);
  const update = useRef(() => {});
  useLayoutEffect(() => {
    update.current = () => {
      let lo = 0;
      let hi = words.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (words[mid]!.start <= player.time + 1e-3) lo = mid + 1;
        else hi = mid;
      }
      const word = words[lo - 1];
      // A long silence marks nothing.
      const el = word && player.time < word.end + 1 ? (text.current?.querySelector<HTMLElement>(`[data-i="${lo - 1}"]`) ?? null) : null;
      if (el === shown.current) return;
      if (shown.current) delete shown.current.dataset.spoken;
      if (el) el.dataset.spoken = "true";
      shown.current = el;
      const box = scroller.current;
      if (!el || !box || busy || !player.playing || Date.now() - scrolled.current < 3000) return;
      const y = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (y < 40 || y > box.clientHeight * 0.7) box.scrollTo({ top: box.scrollTop + y - box.clientHeight * 0.3, behavior: "smooth" });
    };
    if (shown.current && !shown.current.isConnected) shown.current = null;
    update.current();
  });
  useEffect(() => player.subscribe(() => update.current()), [player]);
  // Someone reading ahead isn't pulled back.
  useEffect(() => {
    const box = scroller.current;
    const onWheel = () => (scrolled.current = Date.now());
    box?.addEventListener("wheel", onWheel, { passive: true });
    return () => box?.removeEventListener("wheel", onWheel);
  }, [scroller]);
}

/* ---------------------------------------------------------------- the small black menu */

const EMOJIS = ["🔥", "✅", "❌", "⚠️", "💡", "👉", "👀", "💪", "👏", "🎉", "😂", "😍", "🤔", "😱", "❤️", "⭐", "💰", "📈", "⏰", "🔧", "🚀", "🎯", "📍", "📞", "🚚", "🏠", "🌱", "☀️", "💯", "🙌"];

function WordMenu({ container, onEdit }: { container: RefObject<HTMLDivElement | null>; onEdit: () => void }) {
  const ed = useEditor();
  const { scene, doc, selection, change, removeSelection } = ed;
  const range = selection as { kind: "words"; from: number; to: number };
  const bar = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [emoji, setEmojiOpen] = useState(false);
  const ids = selectedIds(scene, range);
  const all = (list: readonly string[]) => ids.every((id) => list.includes(id));
  const first = scene.words[range.from]!;
  const single = range.from === range.to;
  const block = scene.blocks.find((b) => b.words.some((w) => w.key === first.key));

  // Under the last selected word, but never outside the panel.
  useLayoutEffect(() => {
    const box = container.current;
    const el = box?.querySelector<HTMLElement>(`[data-i="${range.to}"]`);
    const me = bar.current;
    if (!box || !el || !me) return;
    const left = Math.max(6, Math.min(el.offsetLeft + el.offsetWidth / 2 - me.offsetWidth / 2, box.clientWidth - me.offsetWidth - 10));
    me.style.left = `${left}px`;
    me.style.top = `${el.offsetTop + el.offsetHeight + 6}px`;
  });

  const align = async () => {
    try {
      const strips = new Map(await Promise.all([...new Set(scene.words.slice(range.from, range.to + 1).map((w) => w.word.clipId))].map(async (id) => [id, await loadStrip(ed.state.clips.find((c) => c.id === id)!)] as const)));
      const next = ids.reduce((d, id) => {
        const strip = strips.get(d.words.find((w) => w.id === id)!.clipId)!;
        return alignWord(d, id, strip.peaks, strip.peaksPerSecond);
      }, doc);
      if (next === doc) toast.info("De timing klopt al met het geluid.");
      else {
        change(() => next);
        toast.success("De timing volgt het geluid weer.");
      }
    } catch (error) {
      toast.error(error);
    }
  };

  const ITEM = "press flex h-[30px] items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-ink hover:bg-white/10 aria-pressed:text-accent-ink [&_svg]:size-3.5";
  return (
    <>
      <div
        ref={bar}
        role="toolbar"
        aria-label="Acties voor de selectie"
        className="absolute z-10 flex origin-top animate-pop-in gap-0.5 rounded-[10px] border border-[#34343a] bg-[#26262b] p-1 leading-none whitespace-nowrap shadow-[0_10px_30px_rgb(0_0_0/0.5)]"
      >
        <button type="button" aria-pressed={all(doc.edit.accentWordIds)} className={ITEM} onClick={() => change((d) => toggleAccent(d, ids))}>
          Accent
        </button>
        <button type="button" className={ITEM} onClick={removeSelection}>
          {doc.linkCuts ? "Knippen" : all(doc.edit.hiddenWordIds) ? "Tonen" : "Verbergen"}
        </button>
        <button type="button" className={ITEM} onClick={() => setAdding(true)}>
          + Woordenlijst
        </button>
        <Popover
          open={emoji}
          onOpenChange={setEmojiOpen}
          className="grid w-[246px] grid-cols-6 gap-0.5 p-2"
          trigger={<span aria-hidden className="w-0" />}
        >
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`Emoji ${e}`}
              className="press flex size-9 items-center justify-center rounded-lg text-lg hover:bg-press"
              onClick={() => {
                change((d) => setEmoji(d, scene.words[range.to]!.id, e));
                setEmojiOpen(false);
              }}
            >
              {e}
            </button>
          ))}
        </Popover>
        <Menu
          align="start"
          trigger={
            <button type="button" aria-label="Meer acties" className={cn(ITEM, "px-1.5")}>
              <Ellipsis />
            </button>
          }
          items={[
            single && { label: "Tekst verbeteren", icon: <Pencil />, keys: "Enter", onSelect: () => setTimeout(onEdit, 50) },
            { label: "Emoji erachter", icon: <Smile />, onSelect: () => setTimeout(() => setEmojiOpen(true), 50) },
            !!doc.edit.emojis[scene.words[range.to]!.id] && { label: "Emoji weghalen", icon: <X />, onSelect: () => change((d) => setEmoji(d, scene.words[range.to]!.id, null)) },
            "-",
            { label: "Nieuwe caption vanaf hier", icon: <SplitSquareHorizontal />, disabled: !block || block.words[0]!.key === first.key, onSelect: () => change((d) => splitBlock(d, first.id, block!.words[0]!.id)) },
            { label: "Opnieuw uitlijnen op het geluid", icon: <AudioLines />, onSelect: () => void align() },
          ]}
        />
      </div>
      {adding && <GlossaryDialog ids={ids} heard={scene.words.slice(range.from, range.to + 1).map((w) => w.text).join(" ")} onClose={() => setAdding(false)} />}
    </>
  );
}

function GlossaryDialog({ ids, heard, onClose }: { ids: string[]; heard: string; onClose: () => void }) {
  const { state, doc, change } = useEditor();
  const bare = heard.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  const [term, setTerm] = useState(bare);
  const [everywhere, setEverywhere] = useState(true);
  const others = ids.length === 1 ? sameWords(doc.words, heard).filter((w) => w.id !== ids[0]) : [];
  const differs = term.trim() !== bare;
  return (
    <FormDialog
      open
      onClose={onClose}
      title="Toevoegen aan de woordenlijst"
      description={`Bij volgende video's van ${state.client.name} wordt dit meteen goed geschreven.`}
      submit="Toevoegen"
      disabled={!term.trim()}
      onSubmit={async () => {
        const added = await addTerms(state.client, [term]);
        if (differs)
          change((d) => {
            const fixed = correctRun(d, ids, term);
            return everywhere && !/\s/.test(term.trim()) ? correctWords(fixed, others.map((w) => w.id), term.trim()) : fixed;
          });
        toast.success(added ? `“${term.trim()}” staat in de woordenlijst.` : `“${term.trim()}” stond al in de woordenlijst.`);
      }}
    >
      <Field label="Zo schrijf je het" hint={differs ? `“${bare}” wordt in het script verbeterd.` : undefined}>
        <Input autoFocus value={term} maxLength={49} onChange={(e) => setTerm(e.target.value)} onFocus={(e) => e.target.select()} />
      </Field>
      {differs && others.length > 0 && !/\s/.test(term.trim()) && (
        <label className="flex items-center gap-3">
          <Switch checked={everywhere} onChange={setEverywhere} label="Ook op de andere plekken verbeteren" />
          <span className="text-dim">{others.length === 1 ? "Ook de andere plek" : `Ook de ${others.length} andere plekken`} in deze video verbeteren</span>
        </label>
      )}
    </FormDialog>
  );
}

/* ---------------------------------------------------------------- search and replace */

const NOT_MERGED = "Woorden met een knip ertussen kunnen niet één woord worden. Verbeter ze los.";

function SearchBar({ query, onQuery, matches, index, onIndex, onClose }: { query: string; onQuery: (q: string) => void; matches: Match[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { scene, doc, change } = useEditor();
  const [replacement, setReplacement] = useState("");
  const idsOf = (m: Match) => scene.words.slice(m.from, m.to + 1).map((w) => w.id);
  const step = (by: number) => matches.length && onIndex((index + by + matches.length) % matches.length);
  const replaceAll = () => {
    // The same words can play twice after copying; they are one place in the transcript.
    const unique = [...new Map(matches.map((m) => [idsOf(m).join(), idsOf(m)])).values()];
    let done = 0;
    const next = unique.reduce((acc, ids) => {
      const after = replaceMatch(acc, ids, query, replacement);
      if (after !== acc) done++;
      return after;
    }, doc);
    change(() => next);
    if (done) toast.success(done === 1 ? "1 plek vervangen." : `${done} plekken vervangen.`);
    if (done < unique.length) toast.info(NOT_MERGED);
  };
  return (
    <div className="enter flex shrink-0 flex-col gap-2 border-y border-line bg-well/60 px-4 py-3">
      <div className="flex items-center gap-1">
        <div className="relative flex-1">
          <Input
            id="script-search"
            autoFocus
            value={query}
            placeholder="Zoeken"
            aria-label="Zoeken in het script"
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              }
              if (e.key === "Escape") onClose();
            }}
            className="pr-14"
          />
          {query.trim() && (
            <span aria-live="polite" className="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">
              {matches.length ? `${index + 1}/${matches.length}` : "0"}
            </span>
          )}
        </div>
        <IconButton label="Vorige" disabled={!matches.length} onClick={() => step(-1)}>
          <ChevronUp />
        </IconButton>
        <IconButton label="Volgende" disabled={!matches.length} onClick={() => step(1)}>
          <ChevronDown />
        </IconButton>
        <IconButton label="Sluiten" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const m = matches[index];
          if (!m) return;
          if (replaceMatch(doc, idsOf(m), query, replacement) === doc) toast.info(NOT_MERGED);
          else change((d) => replaceMatch(d, idsOf(m), query, replacement));
        }}
      >
        <Input value={replacement} placeholder="Vervangen door" aria-label="Vervangen door" onChange={(e) => setReplacement(e.target.value)} className="flex-1" />
        <button type="submit" disabled={!matches.length} className="press h-8 rounded-lg px-2.5 font-medium text-ink hover:bg-active disabled:opacity-40">
          Vervang
        </button>
        <button type="button" disabled={!matches.length} onClick={replaceAll} className="press h-8 rounded-lg px-2.5 font-medium text-ink hover:bg-active disabled:opacity-40">
          Alles
        </button>
      </form>
    </div>
  );
}
