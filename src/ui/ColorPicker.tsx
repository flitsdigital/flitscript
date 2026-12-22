import { Pipette } from "lucide-react";
import { HexAlphaColorPicker, HexColorInput, HexColorPicker } from "react-colorful";
import { Popover } from "./kit";

const SWATCHES = ["#FFFFFF", "#17171A", "#4C8DFF", "#3DD68C", "#FFD400", "#FF8A5B", "#FF3B5C", "#C9A7FF"];

type Props = {
  label: string;
  /** #RRGGBB, or #RRGGBBAA when `alpha` is set. */
  value: string;
  onChange: (hex: string) => void;
  alpha?: boolean;
};

export function ColorPicker({ label, value, onChange, alpha = false }: Props) {
  const rgb = value.slice(0, 7).toUpperCase();
  const suffix = alpha && value.length === 9 ? value.slice(7) : "";
  const pick = (hex: string) => {
    // The field also reports short forms like #FFF while typing.
    const full = /^#[0-9a-f]{3,4}$/i.test(hex) ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
    if (!/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(full)) return;
    onChange((full.slice(0, 7) + (alpha ? (full.length === 9 ? full.slice(7) : suffix) : "")).toUpperCase());
  };
  const eyedrop = async () => {
    try {
      pick((await new window.EyeDropper().open()).sRGBHex);
    } catch {
      // cancelled with Escape
    }
  };
  return (
    <Popover
      align="end"
      className="flex w-60 flex-col gap-3"
      trigger={
        <button type="button" className="press flex h-8 w-full items-center gap-2.5 rounded-lg text-left text-[13px] text-dim hover:text-ink">
          <span className="flex-1">{label}</span>
          <span className="text-xs text-muted">{rgb}</span>
          <span className="size-6 shrink-0 rounded-md border border-white/15" style={{ background: value }} />
        </button>
      }
    >
      {alpha ? <HexAlphaColorPicker color={value.length === 9 ? value : `${value}FF`} onChange={pick} /> : <HexColorPicker color={rgb} onChange={pick} />}
      <div className="grid grid-cols-8 gap-1.5">
        {SWATCHES.map((s) => (
          <button key={s} type="button" aria-label={s} title={s} aria-pressed={s === rgb} onClick={() => pick(s)} className="press aspect-square rounded-full border border-white/15 aria-pressed:ring-2 aria-pressed:ring-accent" style={{ background: s }} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <HexColorInput
          color={alpha ? value : rgb}
          onChange={pick}
          alpha={alpha}
          prefixed
          aria-label={`${label} (hex)`}
          className="h-8 w-full rounded-lg border border-line2 bg-well px-2.5 text-[13px] uppercase outline-none focus:border-accent"
        />
        {"EyeDropper" in window && (
          <button type="button" title="Kleur van het scherm pakken" aria-label="Kleur van het scherm pakken" onClick={() => void eyedrop()} className="press flex size-8 shrink-0 items-center justify-center rounded-lg border border-line2 text-dim hover:bg-press hover:text-ink">
            <Pipette className="size-3.5" />
          </button>
        )}
      </div>
    </Popover>
  );
}
