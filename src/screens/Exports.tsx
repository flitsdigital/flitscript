import { Link, useNavigate } from "@tanstack/react-router";
import { Download, MoreHorizontal, RotateCw, SquarePen, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ago, bytes } from "../app/format";
import { Page } from "../app/Shell";
import { useSession } from "../app/session";
import { useTitle } from "../app/title";
import { downloadFile } from "../data/files";
import { remove, useExports, type ExportInfo } from "../data/queries";
import { resolutionLabel } from "../engine/output";
import type { ExportSettings } from "../export/plan";
import { cancelExport, exportVersions, statusOf, useExportJobs, type ExportJob } from "../export/queue";
import { Button, Empty, FormDialog, IconButton, Menu, Progress, Skeleton, Tip } from "../ui/kit";
import { toast } from "../ui/toast";
import { Thumb } from "./VideoCard";

export function Exports() {
  useTitle("Exports");
  const { workspace } = useSession();
  const jobs = useExportJobs();
  const exports = useExports(workspace.id);
  return (
    <Page className="max-w-[1080px]">
      <header className="flex flex-col gap-1">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Exports</h1>
        <p className="text-[13.5px] text-muted">Alles wat er gemaakt is. Laat dit tabblad open zolang er een export loopt.</p>
      </header>
      {exports.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[72px]" />
          ))}
        </div>
      ) : exports.data?.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line bg-well">
          {exports.data.map((e) => (
            <Row key={e.id} item={e} job={jobs.find((j) => j.id === e.id)} />
          ))}
        </ul>
      ) : (
        <Empty icon={<Download />} title={exports.isError ? "Exports konden niet worden geladen" : "Nog geen exports"} action={exports.isError && <Button onClick={() => void exports.refetch()}>Opnieuw proberen</Button>}>
          {!exports.isError && "Open een video en klik op Exporteren. Het resultaat staat daarna hier."}
        </Empty>
      )}
    </Page>
  );
}

const describe = (s: ExportSettings) => (s.kind === "mp4" ? [resolutionLabel(s.short), !s.captions && "zonder captions"].filter(Boolean).join(" · ") : s.kind.toUpperCase());
/** A running export reports every ten seconds; silence means its tab was closed. */
const isAbandoned = (e: ExportInfo) => (e.status === "running" || e.status === "queued") && Date.now() - Date.parse(e.updated_at) > 60_000;

function Row({ item, job }: { item: ExportInfo; job: ExportJob | undefined }) {
  const { workspace } = useSession();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const settings = item.settings as unknown as ExportSettings;
  const busy = !!job || ((item.status === "running" || item.status === "queued") && !isAbandoned(item));
  const done = item.status === "done" && !!item.r2_key;
  const again = () => void exportVersions([item.version_id], settings).catch(toast.error);
  const editor = { to: "/video/$videoId", params: { videoId: item.version.video_id }, search: { versie: item.version_id } } as const;

  return (
    <li className="group flex h-[72px] items-center gap-4 px-4">
      <Link {...editor} aria-label={`${item.title} openen`} className="press shrink-0">
        <Thumb thumbKey={item.version.video.thumb_key} className="h-12 w-[30px] rounded-md" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-semibold">{item.title}</span>
        <span className="truncate text-[12.5px] text-muted">
          {[item.version.video.client.name, describe(settings), item.size > 0 && bytes(item.size), ago(item.created_at), item.by?.name].filter(Boolean).join(" · ")}
        </span>
      </div>
      {busy ? (
        <>
          <span className="text-[13px] text-muted tabular-nums">{job ? statusOf(job) : "Loopt in een ander tabblad"}</span>
          <Progress value={job?.progress ?? item.progress} className="w-[140px]" />
          {job && (
            <IconButton label="Annuleren" onClick={() => cancelExport(item.id)}>
              <X />
            </IconButton>
          )}
        </>
      ) : done ? (
        <Button size="sm" onClick={() => void downloadFile(item.r2_key!, item.file_name).catch(toast.error)}>
          <Download className="size-3.5!" /> Download
        </Button>
      ) : (
        <>
          <Tip label={item.error ?? (item.status === "canceled" ? "Je hebt deze export gestopt." : "Het tabblad is gesloten voordat de export klaar was.")}>
            <span tabIndex={0} className={item.status === "error" ? "text-[13px] text-bad" : "text-[13px] text-muted"}>
              {item.status === "error" ? "Mislukt" : item.status === "canceled" ? "Geannuleerd" : "Afgebroken"}
            </span>
          </Tip>
          <Button size="sm" onClick={again}>
            <RotateCw className="size-3.5!" /> Opnieuw
          </Button>
        </>
      )}
      {!busy && (
        <Menu
          trigger={
            <IconButton label="Meer">
              <MoreHorizontal />
            </IconButton>
          }
          items={[
            done && { label: "Opnieuw exporteren", icon: <RotateCw />, onSelect: again },
            { label: "Openen in de editor", icon: <SquarePen />, onSelect: () => void navigate(editor) },
            "-",
            { label: "Verwijderen", icon: <Trash2 />, danger: true, onSelect: () => setDeleting(true) },
          ]}
        />
      )}
      <FormDialog open={deleting} onClose={() => setDeleting(false)} title="Export verwijderen?" description="Het bestand gaat weg. De video en zijn versies blijven staan." submit="Verwijderen" danger onSubmit={() => remove(workspace.id, "export", item.id)} />
    </li>
  );
}
