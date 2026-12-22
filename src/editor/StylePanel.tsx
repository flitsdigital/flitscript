import { Link } from "@tanstack/react-router";
import { RotateCcw, Star } from "lucide-react";
import { withKnownFont } from "../fonts/client-fonts";
import { Button } from "../ui/kit";
import { CaptionSample } from "../ui/CaptionSample";
import { useEditor } from "./context";

export function StylePanel() {
  const { styles, doc, change, state, version } = useEditor();
  const chosen = styles.find((s) => s.id === doc.styleId) ?? styles.find((s) => s.id === state.client.default_style_id);
  return (
    <>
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
              onClick={() => change((d) => (d.styleId === s.id ? d : { ...d, styleId: s.id }))}
              className="press flex shrink-0 flex-col gap-2 rounded-[10px] border border-[#26262a] p-2 text-left text-[13px] font-medium hover:border-[#3a3a42] aria-checked:border-accent-line aria-checked:bg-accent-bg"
            >
              <CaptionSample style={withKnownFont(s.config)} className="w-full" />
              <span className="flex items-center justify-between gap-2 px-0.5">
                <span className="truncate">{s.name}</span>
                {s.id === state.client.default_style_id && <Star aria-label="Standaardstijl" className="size-3 shrink-0 fill-[#7fb2ff] text-[#7fb2ff]" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 flex-col gap-2.5 border-t border-line p-3.5">
        {chosen && (
          <Link
            to="/klant/$clientId"
            params={{ clientId: state.client.id }}
            search={{ tab: "stijlen", stijl: chosen.id, terug: version.id }}
            className="press flex h-[34px] items-center justify-center rounded-lg border border-[#26262a] font-medium hover:bg-active"
          >
            Stijl aanpassen
          </Link>
        )}
        {doc.edit.position ? (
          <Button size="sm" variant="ghost" className="rounded-lg" onClick={() => change((d) => ({ ...d, edit: { ...d.edit, position: null } }))}>
            <RotateCcw /> Positie van de stijl
          </Button>
        ) : (
          <p className="px-1 text-xs leading-normal text-faint">Sleep de caption in de preview om hem alleen in deze versie te verplaatsen.</p>
        )}
      </div>
    </>
  );
}
