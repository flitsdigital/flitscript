import { Link, useNavigate } from "@tanstack/react-router";
import { MoreHorizontal, Pencil, RotateCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { clock, plural } from "../app/format";
import { useSession } from "../app/session";
import { useFileUrl } from "../data/files";
import { remove, renameVideo, type VideoWithVersions } from "../data/queries";
import { cancelJob, isStalled, resumeUpload, STAGE_LABEL, useJobs, useStalledCheck, type Stage } from "../upload/jobs";
import { Button, Field, FormDialog, IconButton, Input, Menu, Progress, Skeleton } from "../ui/kit";
import { cn } from "../ui/cn";
import { toast } from "../ui/toast";

export function Thumb({ thumbKey, className, children }: { thumbKey: string | null; className?: string; children?: React.ReactNode }) {
  const url = useFileUrl(thumbKey);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={cn("relative overflow-hidden rounded-xl border border-line bg-gradient-to-br from-[#26262b] to-well", className)}>
      {url && <img src={url} alt="" draggable={false} onLoad={() => setLoaded(true)} className={cn("size-full object-cover transition-[opacity,transform] duration-300 ease-out group-hover:scale-[1.02]", !loaded && "opacity-0")} />}
      {thumbKey && !loaded && <Skeleton className="absolute inset-0 rounded-none" />}
      {children}
    </div>
  );
}
export const Duration = ({ seconds }: { seconds: number }) => <span className="absolute right-2 bottom-2 rounded-md bg-ground/75 px-[7px] py-0.5 text-[11.5px] font-semibold">{clock(seconds)}</span>;

export function VideoCard({ video, client }: { video: VideoWithVersions; client: string }) {
  const { workspace } = useSession();
  const job = useJobs().find((j) => j.videoId === video.id);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const [title, setTitle] = useState(video.title);
  const ready = video.status === "ready" && !job;
  const version = video.versions[0];

  const thumb = (
    <Thumb thumbKey={video.thumb_key} className="h-[290px]">
      {ready ? <Duration seconds={version?.duration ?? video.duration} /> : <Status video={video} client={client} />}
    </Thumb>
  );
  return (
    <article className="group enter relative flex flex-col gap-2.5">
      {ready ? (
        <Link to="/video/$videoId" params={{ videoId: video.id }} search={{ versie: version?.id }} preload="intent" className="press rounded-xl" aria-label={`${video.title} openen`}>
          {thumb}
        </Link>
      ) : (
        thumb
      )}
      <div className="flex items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="truncate text-sm font-semibold" title={video.title}>
            {video.title}
          </h3>
          <span className="text-[12.5px] text-muted">{ready ? plural(video.versions.length, "versie", "versies") : "Net geüpload"}</span>
        </div>
        <Menu
          trigger={
            <IconButton label="Meer" className="size-7 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
              <MoreHorizontal />
            </IconButton>
          }
          items={[
            { label: "Naam wijzigen", icon: <Pencil />, onSelect: () => (setTitle(video.title), setDialog("rename")) },
            "-",
            { label: "Verwijderen", icon: <Trash2 />, danger: true, onSelect: () => setDialog("delete") },
          ]}
        />
      </div>

      <FormDialog open={dialog === "rename"} onClose={() => setDialog(null)} title="Naam wijzigen" submit="Opslaan" disabled={!title.trim()} onSubmit={() => renameVideo(video.id, title)}>
        <Field label="Naam van de video">
          <Input autoFocus maxLength={200} value={title} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </FormDialog>
      <FormDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        title={`“${video.title}” verwijderen?`}
        description="De originele video, alle versies en alle exports gaan mee. Dit kun je niet terugdraaien."
        submit="Definitief verwijderen"
        danger
        onSubmit={async () => {
          cancelJob(video.id);
          await remove(workspace.id, "video", video.id);
          toast.success("Video verwijderd");
          void navigate({ to: "." });
        }}
      />
    </article>
  );
}

/** Uploading, preparing or transcribing; or what went wrong and how to go on. */
function Status({ video, client }: { video: VideoWithVersions; client: string }) {
  const job = useJobs().find((j) => j.videoId === video.id);
  useStalledCheck();
  const [busy, setBusy] = useState(false);
  const failed = !job && video.status === "error";
  const stalled = !job && isStalled(video);
  const stage = job?.stage ?? (video.status as Stage);
  const progress = job?.progress ?? video.progress;

  async function resume() {
    setBusy(true);
    await resumeUpload(video, client).catch(toast.error);
    setBusy(false);
  }
  return (
    <>
      <div className="absolute inset-0 bg-ground/55" />
      <div className="absolute inset-x-2.5 bottom-2.5 flex flex-col gap-2 rounded-[10px] border border-line2 bg-raised px-3 py-2.5 text-[12.5px]" role="status">
        {failed || stalled ? (
          <>
            <span className={cn("line-clamp-5", failed && "text-bad")}>{failed ? (video.error ?? "Er ging iets mis.") : "Upload onderbroken."}</span>
            <Button size="sm" className="h-7" loading={busy} onClick={() => void resume()}>
              {!busy && <RotateCw />} {failed ? "Opnieuw proberen" : "Hervatten"}
            </Button>
          </>
        ) : job?.waiting ? (
          <span className="text-dim">Wacht op andere uploads</span>
        ) : (
          <>
            <span className="flex justify-between">
              <span>{STAGE_LABEL[stage]}</span>
              {stage !== "transcribing" && <span className="text-muted">{Math.round(progress * 100)}%</span>}
            </span>
            {stage === "transcribing" ? <div className="h-1 animate-shimmer rounded-full bg-accent" /> : <Progress value={progress} label={STAGE_LABEL[stage]} />}
          </>
        )}
      </div>
    </>
  );
}
