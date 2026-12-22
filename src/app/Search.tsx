import { useNavigate } from "@tanstack/react-router";
import { MessageSquareQuote, Search as SearchIcon } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { useFileUrl } from "../data/files";
import { useClients, useRecent, useSearch, type SearchHit } from "../data/queries";
import { cn } from "../ui/cn";
import { Badge, Spinner } from "../ui/kit";
import { useSession } from "./session";

const SearchContext = createContext<{ open: () => void }>({ open: () => {} });
export const useSearchDialog = () => use(SearchContext);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  return (
    <SearchContext value={value}>
      {children}
      <D.Root open={open} onOpenChange={setOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-[60] bg-black/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
          <div className="pointer-events-none fixed inset-0 z-[60] flex justify-center px-6 pt-[14vh]">
            <D.Content aria-describedby={undefined} className="pointer-events-auto flex h-fit max-h-[62vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line2 bg-surface shadow-float focus:outline-none data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in">
              <D.Title className="sr-only">Zoeken</D.Title>
              <Palette onDone={() => setOpen(false)} />
            </D.Content>
          </div>
        </D.Portal>
      </D.Root>
    </SearchContext>
  );
}

const GROUP = { client: "Klanten", video: "Video's", spoken: "Wat er gezegd wordt" };

function Palette({ onDone }: { onDone: () => void }) {
  const { workspace } = useSession();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 120);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useSearch(workspace.id, query);
  const clients = useClients(workspace.id);
  const recent = useRecent(workspace.id);
  // Nothing typed yet: what you most likely want is what you did last.
  const hits = useMemo((): SearchHit[] => {
    if (query) return search.data ?? [];
    const none = { snippet: null, version_id: null, thumb_key: null, subtitle: null };
    return [
      ...(clients.data ?? []).slice(0, 5).map((c) => ({ ...none, kind: "client" as const, id: c.id, title: c.name, color: c.color })),
      ...(recent.data ?? []).slice(0, 5).map((r) => ({ ...none, kind: "video" as const, id: r.video.id, title: r.video.title, subtitle: r.client.name, version_id: r.id, color: r.client.color, thumb_key: r.video.thumb_key })),
    ];
  }, [query, search.data, clients.data, recent.data]);
  useEffect(() => setIndex(0), [hits]);

  function choose(hit: SearchHit | undefined) {
    if (!hit) return;
    onDone();
    if (hit.kind === "client") void navigate({ to: "/klant/$clientId", params: { clientId: hit.id }, search: { tab: "videos" } });
    else void navigate({ to: "/video/$videoId", params: { videoId: hit.id }, search: { versie: hit.version_id ?? undefined, zoek: hit.kind === "spoken" ? query : undefined } });
  }

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <SearchIcon className="size-[17px] text-muted" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="zoekresultaten"
          aria-activedescendant={hits[index] && `hit-${index}`}
          aria-label="Zoek een klant, video of iets wat er gezegd wordt"
          placeholder="Zoek een klant, video of iets wat er gezegd wordt"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (hits.length) setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(hits[index]);
            }
          }}
          className="h-14 flex-1 bg-transparent text-[15px] focus:outline-none"
        />
        {search.isFetching && <Spinner />}
      </div>
      <div id="zoekresultaten" role="listbox" aria-label="Resultaten" className="scroll min-h-0 p-2">
        {hits.map((hit, i) => (
          <div key={`${hit.kind}${hit.id}`}>
            {hits[i - 1]?.kind !== hit.kind && <div className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-faint">{GROUP[hit.kind]}</div>}
            <Row id={`hit-${i}`} hit={hit} query={query} active={i === index} onHover={() => setIndex(i)} onClick={() => choose(hit)} />
          </div>
        ))}
        {query && !hits.length && !search.isFetching && <p className="px-3 py-10 text-center text-muted">Niets gevonden voor “{query}”.</p>}
        {!query && !hits.length && <p className="px-3 py-10 text-center text-muted">Hier vind je straks je klanten en video's terug.</p>}
      </div>
    </>
  );
}

function Row({ id, hit, query, active, onHover, onClick }: { id: string; hit: SearchHit; query: string; active: boolean; onHover: () => void; onClick: () => void }) {
  const thumb = useFileUrl(hit.thumb_key);
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      ref={(el) => {
        if (active) el?.scrollIntoView({ block: "nearest" });
      }}
      onPointerMove={() => !active && onHover()}
      onClick={onClick}
      className={cn("flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-1.5", active && "bg-active")}
    >
      {hit.kind === "client" ? (
        <Badge name={hit.title} color={hit.color} size={26} />
      ) : (
        <span className="flex h-9 w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-md bg-press">{thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : <MessageSquareQuote className="size-3.5 text-muted" />}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{hit.title}</span>
        {hit.snippet && (
          <span className="truncate text-[12.5px] text-muted">
            <Highlight text={hit.snippet} query={query} />
          </span>
        )}
      </span>
      {hit.subtitle && <span className="shrink-0 text-[12.5px] text-faint">{hit.subtitle}</span>}
    </div>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  const at = text.toLocaleLowerCase("nl").indexOf(query.toLocaleLowerCase("nl"));
  if (at < 0) return text;
  // Starts close to the match, so it stays visible when the row cuts the rest off.
  const from = text.lastIndexOf(" ", Math.max(0, at - 24)) + 1;
  return (
    <>
      {from > 0 && "… "}
      {text.slice(from, at)}
      <mark className="bg-transparent font-medium text-accent-ink">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}
