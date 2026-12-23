import { Check, ChevronDown, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { bytes, clock } from "../app/format";
import { useFileUrl } from "../data/files";
import type { Project } from "../editor/project";
import { resolutionLabel, resolutionsFor } from "../engine/output";
import { frameSize } from "../engine/scene";
import { totalDuration } from "../engine/timeline";
import type { VideoMeta } from "../media/probe";
import { cn } from "../ui/cn";
import { Button, Dialog, IconButton, Segmented, Select, Switch } from "../ui/kit";
import { toast } from "../ui/toast";
import { DEFAULT_SETTINGS, estimateBytes, extensionFor, mainClip, QUALITY_LABEL, type ExportSettings } from "./plan";
import { exportVersions } from "./queue";

const REMEMBER = "export-settings";
function remembered(): ExportSettings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(REMEMBER) ?? "{}") as Partial<ExportSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function ExportDialog({ project, versionId, onClose }: { project: Project; versionId: string; onClose: () => void }) {
  const { versions, clips: rows, video } = useSyncExternalStore(project.subscribe, project.getState);
  const thumb = useFileUrl(video.thumb_key);
  const clips = rows.map((c) => ({ id: c.id, meta: c.meta as unknown as VideoMeta }));
  const [picked, setPicked] = useState<readonly string[]>([versionId]);
  const [settings, setSettings] = useState(remembered);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => localStorage.setItem(REMEMBER, JSON.stringify(settings)), [settings]);
  const patch = (p: Partial<ExportSettings>) => setSettings((s) => ({ ...s, ...p }));

  const chosen = versions.filter((v) => picked.includes(v.id));
  // What the sharpest chosen version can have; the others never go above their own.
  const options = [...new Set((chosen.length ? chosen : versions).flatMap((v) => resolutionsFor(mainClip(clips, v.edit.segments).meta)))].sort((a, b) => a - b);
  const short = Math.min(settings.short, options.at(-1)!);
  const video4 = settings.kind === "mp4";
  const size = video4
    ? chosen.reduce((sum, v) => {
        const { meta } = mainClip(clips, v.edit.segments);
        return sum + estimateBytes(meta, v.edit.segments, frameSize(v.format, Math.min(short, resolutionsFor(meta).at(-1)!)), settings.quality);
      }, 0)
    : 0;
  const container = video4 && chosen.length && chosen.every((v) => extensionFor(clips, v.edit.segments, "mp4") === "mov") ? "MOV" : "MP4";
  const summary = video4 ? [`${container} ${settings.captions ? "met" : "zonder"} captions`, resolutionLabel(short), QUALITY_LABEL[settings.quality]].join(" · ") : settings.kind === "srt" ? "Ondertitelbestand (SRT)" : "Ondertitelbestand (VTT)";

  const start = async () => {
    setBusy(true);
    try {
      await project.flush();
      if (project.unsaved) throw new Error("Je laatste wijzigingen zijn nog niet opgeslagen. Los dat eerst op, dan klopt je export.");
      await exportVersions(
        chosen.map((v) => v.id),
        { ...settings, short },
      );
      if (video4) toast.info(chosen.length > 1 ? `${chosen.length} exports lopen. Bovenin zie je hoe ver ze zijn.` : "De export loopt. Bovenin zie je hoe ver hij is.");
      onClose();
    } catch (error) {
      toast.error(error);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title="Exporteren" hideTitle className="max-w-[480px] bg-[#18181b]">
      <div className="-mb-1 flex items-center justify-between">
        <span aria-hidden className="text-[19px] font-semibold">
          Exporteren
        </span>
        <IconButton label="Sluiten" onClick={onClose} className="-mr-2">
          <X />
        </IconButton>
      </div>

      <div role="group" aria-label="Versies" className="scroll -mx-1 flex max-h-[300px] flex-col gap-1.5 px-1">
        {versions.map((v) => {
          const on = picked.includes(v.id);
          return (
            <button
              key={v.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => setPicked(on ? picked.filter((id) => id !== v.id) : [...picked, v.id])}
              className="press flex shrink-0 items-center gap-3 rounded-xl border border-active px-3.5 py-3 text-left hover:border-[#3a3a42] aria-checked:border-accent-line aria-checked:bg-accent-bg"
            >
              <span className={cn("flex size-[18px] items-center justify-center rounded-[5px] border-[1.5px] transition-colors duration-150", on ? "border-accent bg-accent text-white" : "border-[#4a4a52]")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
              <span className="h-9 w-[22px] shrink-0 overflow-hidden rounded bg-gradient-to-br from-[#5a4636] to-[#15110d]">{thumb && <img src={thumb} alt="" className="size-full object-cover" />}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{v.name}</span>
              <span className="text-[12.5px] text-muted tabular-nums">
                {v.format} · {clock(totalDuration(v.edit.segments))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-active bg-well">
        <div className="flex items-center gap-2.5 px-3.5 py-3">
          <span className="min-w-0 flex-1 text-soft">{summary}</span>
          <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className="press flex items-center gap-1 text-[13px] font-semibold text-[#7fb2ff] hover:text-accent-ink">
            {editing ? "Klaar" : "Wijzigen"}
            <ChevronDown className={cn("size-3.5 transition-transform duration-200 ease-out", editing && "rotate-180")} />
          </button>
        </div>
        <div className="grid transition-[grid-template-rows] duration-200 ease-out" style={{ gridTemplateRows: editing ? "1fr" : "0fr" }}>
          <div inert={!editing} className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-3 border-t border-active px-3.5 py-3.5 text-[13px]">
              <Row label="Bestand">
                <Segmented
                  label="Bestand"
                  value={settings.kind}
                  options={[
                    { value: "mp4", label: "Video" },
                    { value: "srt", label: "SRT" },
                    { value: "vtt", label: "VTT" },
                  ]}
                  onChange={(kind) => patch({ kind })}
                />
              </Row>
              {video4 && (
                <>
                  <Row label="Captions in beeld">
                    <Switch label="Captions in beeld" checked={settings.captions} onChange={(captions) => patch({ captions })} />
                  </Row>
                  <Row label="Resolutie">
                    <Segmented label="Resolutie" value={String(short)} options={options.map((o) => ({ value: String(o), label: resolutionLabel(o) }))} onChange={(o) => patch({ short: Number(o) === options.at(-1) ? 2160 : Number(o) })} />
                  </Row>
                  <Row label="Kwaliteit">
                    <Select
                      label="Kwaliteit"
                      className="w-[190px]"
                      value={settings.quality}
                      options={[
                        { value: "hoog", label: "Hoog", hint: "om te plaatsen" },
                        { value: "middel", label: "Gemiddeld" },
                        { value: "laag", label: "Laag", hint: "om te delen" },
                      ]}
                      onChange={(quality) => patch({ quality })}
                    />
                  </Row>
                  <p className="text-xs text-faint">
                    {chosen.length > 0 && `Ongeveer ${bytes(size)}. `}Beeldsnelheid en geluid blijven zoals het origineel.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <Button variant="primary" className="h-[46px] text-[15px]" disabled={!chosen.length} loading={busy} onClick={() => void start()}>
        {chosen.length > 1 ? `${chosen.length} versies exporteren` : "Exporteren"}
      </Button>
    </Dialog>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex min-h-8 items-center justify-between gap-3">
    <span className="text-dim">{label}</span>
    {children}
  </div>
);
