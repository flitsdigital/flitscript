import { Link } from "@tanstack/react-router";
import { ChevronLeft, RotateCcw, SlidersHorizontal, Star } from "lucide-react";
import { useRef, useState } from "react";
import { setVersionStyle, versionStyle } from "../engine/edits";
import { DEFAULT_STYLE } from "../engine/presets";
import type { CaptionStyle } from "../engine/types";
import { withKnownFont } from "../fonts/client-fonts";
import { Controls } from "../screens/StyleGallery";
import { CaptionSample } from "../ui/CaptionSample";
import { Button, IconButton } from "../ui/kit";
import { useEditor } from "./context";

export function StylePanel() {
  const { styles, doc, change, state, version } = useEditor();
  const [adjusting, setAdjusting] = useState(false);
  // One drag on a slider or colour is one step to undo.
  const gesture = useRef(0);
  const chosen = styles.find((s) => s.id === doc.styleId) ?? styles.find((s) => s.id === state.client.default_style_id);
  const base = withKnownFont(chosen?.config ?? DEFAULT_STYLE);
  const adjusted = Object.keys(doc.edit.style).length > 0;
  const here = state.versions.length > 1 ? "deze versie" : "deze video";

  const reset = (adjusted || doc.edit.position) && (
    <Button size="sm" variant="ghost" className="rounded-lg" onClick={() => change((d) => ({ ...d, edit: { ...d.edit, style: {}, position: null } }))}>
      <RotateCcw /> Terug naar de stijl
    </Button>
  );

  if (adjusting) {
    const look = (edit: typeof doc.edit): CaptionStyle => ({ ...withKnownFont(versionStyle(base, edit)), position: edit.position ?? base.position });
    const next = () => void gesture.current++;
    return (
      <div className="flex min-h-0 w-[290px] flex-1 flex-col text-[13px]" onPointerDownCapture={next} onKeyDownCapture={(e) => !e.repeat && next()}>
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-active pr-4 pl-2">
          <IconButton label="Terug naar de stijlen" onClick={() => setAdjusting(false)}>
            <ChevronLeft />
          </IconButton>
          <h2 className="truncate font-semibold">Alleen {here}</h2>
        </div>
        <div className="scroll min-h-0 flex-1">
          <Controls client={state.client} style={look(doc.edit)} set={(to) => change((d) => setVersionStyle(d, base, to(look(d.edit))), { gesture: `stijl-${gesture.current}` })} />
        </div>
        <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3.5">{reset || <p className="px-1 text-xs leading-normal text-faint">Wat je hier wijzigt, geldt alleen voor {here}. De rest volgt “{chosen?.name ?? "de stijl"}”.</p>}</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 w-[clamp(210px,18vw,250px)] flex-1 flex-col">
      <h2 className="flex h-12 shrink-0 items-center px-[18px] text-[13px] font-semibold">Caption style</h2>
      <div role="radiogroup" aria-label="Caption style" className="scroll flex min-h-0 flex-1 flex-col gap-2 px-3.5 pb-3">
        {styles.map((s) => {
          const active = s.id === chosen?.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => change((d) => (active ? d : { ...d, styleId: s.id, edit: { ...d.edit, style: {} } }))}
              className="press flex shrink-0 flex-col gap-2 rounded-[10px] border border-[#26262a] p-2 text-left text-[13px] font-medium hover:border-[#3a3a42] aria-checked:border-accent-line aria-checked:bg-accent-bg"
            >
              <CaptionSample style={withKnownFont(active ? versionStyle(s.config, doc.edit) : s.config)} className="w-full" />
              <span className="flex items-center justify-between gap-2 px-0.5">
                <span className="truncate">{s.name}</span>
                {active && adjusted && <span className="ml-auto shrink-0 text-xs font-normal text-muted">aangepast</span>}
                {s.id === state.client.default_style_id && <Star aria-label="Standaardstijl" className="size-3 shrink-0 fill-[#7fb2ff] text-[#7fb2ff]" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3.5">
        <button type="button" onClick={() => setAdjusting(true)} className="press flex h-[34px] items-center justify-center gap-2 rounded-lg border border-[#26262a] font-medium hover:bg-active">
          <SlidersHorizontal className="size-3.5" /> Pas {here} aan
        </button>
        {chosen && (
          <Link
            to="/klant/$clientId"
            params={{ clientId: state.client.id }}
            search={{ tab: "stijlen", stijl: chosen.id, terug: version.id }}
            className="press flex h-[30px] items-center justify-center rounded-lg text-[13px] text-dim hover:bg-active hover:text-ink"
          >
            Stijl voor alle video's
          </Link>
        )}
        {reset}
      </div>
    </div>
  );
}
