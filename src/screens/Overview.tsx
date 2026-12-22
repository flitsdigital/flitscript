import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDown, CaptionsOff, Search, Sparkles, Upload, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { ClientDialog } from "../app/ClientDialog";
import { greeting } from "../app/format";
import { useSearchDialog } from "../app/Search";
import { useSession } from "../app/session";
import { useClients, useRecent, useUnfinished } from "../data/queries";
import { statusOf, useExportJobs } from "../export/queue";
import { isStalled, STAGE_LABEL, useJobs, useStalledCheck, type Stage } from "../upload/jobs";
import { useUpload } from "../upload/UploadProvider";
import { Button, Empty, Progress, Skeleton } from "../ui/kit";
import { Duration, Thumb } from "./VideoCard";

export function Overview() {
  const { name, workspace } = useSession();
  const search = useSearchDialog();
  const upload = useUpload();
  const navigate = useNavigate();
  const clients = useClients(workspace.id);
  const recent = useRecent(workspace.id);
  const [adding, setAdding] = useState(false);
  const busiest = [...(clients.data ?? [])].sort((a, b) => b.count - a.count).slice(0, 5);
  const isNew = clients.data?.length === 0;

  return (
    <div className="enter flex min-h-full flex-col items-center gap-12 px-12 pt-14 pb-10">
      <section className="flex w-full max-w-[760px] flex-col items-center gap-6">
        <h1 className="text-center text-4xl font-semibold tracking-[-0.025em]">
          {greeting()}, {name}
        </h1>
        <div className="flex h-[60px] w-full items-center gap-3 rounded-full border border-line2 bg-raised pr-2 pl-[22px] shadow-[0_0_0_6px_rgb(76_141_255/0.06),0_18px_50px_rgb(76_141_255/0.10)] transition-[border-color] duration-150 hover:border-[#36363d]">
          <button onClick={search.open} className="flex h-full min-w-0 flex-1 items-center gap-3 text-left text-base text-faint">
            <Search className="size-[18px] shrink-0 text-muted" />
            <span className="truncate">Zoek een klant, video of iets wat er gezegd wordt</span>
          </button>
          <Button variant="primary" size="lg" className="h-11" onClick={() => (isNew ? setAdding(true) : upload.open())}>
            <Upload strokeWidth={2.2} /> Video uploaden
          </Button>
        </div>
        {busiest.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            {busiest.map((c) => (
              <Link key={c.id} to="/klant/$clientId" params={{ clientId: c.id }} search={{ tab: "videos" }} className="press flex h-[34px] items-center gap-2 rounded-full border border-line2 bg-surface px-3.5 text-[13px] font-medium text-dim hover:bg-active hover:text-ink">
                <span className="size-2 rounded-full" style={{ background: c.color }} />
                {c.name}
              </Link>
            ))}
          </div>
        )}
      </section>

      {isNew ? (
        <Welcome onAdd={() => setAdding(true)} />
      ) : (
        <>
          {(recent.isPending || !!recent.data?.length) && (
            <section className="flex w-full max-w-[1080px] flex-col gap-4">
              <h2 className="text-[15px] font-semibold">Verder waar je was</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
                {recent.isPending && [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[280px]" />)}
                {recent.data?.map((v) => (
                  <Link key={v.id} to="/video/$videoId" params={{ videoId: v.video.id }} search={{ versie: v.id }} preload="intent" className="press group flex flex-col gap-2.5 rounded-xl">
                    <Thumb thumbKey={v.video.thumb_key} className="h-[280px]">
                      <Duration seconds={v.duration} />
                    </Thumb>
                    <span className="flex flex-col gap-0.5">
                      <span className="truncate text-sm font-semibold">{v.video.title}</span>
                      <span className="truncate text-[12.5px] text-muted">
                        {v.client.name} · {v.name}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}
          <Busy />
          {recent.data?.length === 0 && (
            <Empty icon={<CaptionsOff />} title="Nog geen video's klaar" action={<Button onClick={() => upload.open()}>Video uploaden</Button>}>
              Sleep een video in dit venster of kies er een. Je kunt verder zodra hij is uitgeschreven.
            </Empty>
          )}
        </>
      )}
      <ClientDialog open={adding} onClose={() => setAdding(false)} onCreated={(clientId) => void navigate({ to: "/klant/$clientId", params: { clientId }, search: { tab: "videos" } })} />
    </div>
  );
}

function Welcome({ onAdd }: { onAdd: () => void }) {
  const steps = [
    { icon: <Users />, title: "Maak een klant", text: "Elke klant krijgt eigen caption styles en een woordenlijst." },
    { icon: <Upload />, title: "Upload een video", text: "Wij schrijven hem uit in het Nederlands, met tijd per woord." },
    { icon: <Sparkles />, title: "Kies een stijl en exporteer", text: "Wat je in de preview ziet, staat precies zo in je export." },
  ];
  return (
    <section className="flex w-full max-w-[860px] flex-col items-center gap-8">
      <ol className="grid w-full grid-cols-3 gap-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-3 rounded-xl border border-line bg-well p-5">
            <span className="flex items-center justify-between text-muted [&_svg]:size-5">
              {s.icon}
              <span className="text-xs text-faint">{i + 1}</span>
            </span>
            <span className="flex flex-col gap-1">
              <span className="font-semibold">{s.title}</span>
              <span className="text-[13px] text-muted">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <Button variant="primary" size="lg" onClick={onAdd}>
        Eerste klant maken
      </Button>
    </section>
  );
}

/** Uploads, transcripts and exports that are running; gone when nothing is. */
function Busy() {
  const { workspace } = useSession();
  const jobs = useJobs();
  useStalledCheck();
  const exporting = useExportJobs();
  const { data: unfinished } = useUnfinished(workspace.id);
  const rows: { key: string; icon: ReactNode; title: string; client: string; status: string; progress: number | null }[] = [
    ...(unfinished ?? [])
      .filter((v) => v.status !== "error" && (jobs.some((j) => j.videoId === v.id) || !isStalled(v)))
      .map((v) => {
        const job = jobs.find((j) => j.videoId === v.id);
        const stage = job?.stage ?? (v.status as Stage);
        return { key: v.id, icon: stage === "transcribing" ? "Aa" : <Upload className="size-3.5" />, title: v.title, client: v.client.name, status: job?.waiting ? "Wacht" : STAGE_LABEL[stage], progress: stage === "transcribing" ? null : (job?.progress ?? v.progress) };
      }),
    ...exporting.filter((e) => e.workspaceId === workspace.id).map((e) => ({ key: e.id, icon: <ArrowDown className="size-3.5" />, title: e.title, client: e.client, status: statusOf(e), progress: e.progress })),
  ];
  if (!rows.length) return null;
  return (
    <section className="flex w-full max-w-[1080px] flex-col gap-3">
      <h2 className="text-[15px] font-semibold">Bezig</h2>
      <div className="divide-y divide-line rounded-xl border border-line bg-well">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-4 px-[18px] py-3.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-raised text-xs text-accent-ink">{r.icon}</span>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold">{r.title}</span> <span className="text-muted">· {r.client}</span>
            </span>
            <span className="text-[13px] text-muted">{r.status}</span>
            {r.progress === null ? <div className="h-1 w-[140px] animate-shimmer rounded-full bg-accent" /> : <Progress value={r.progress} className="w-[140px]" />}
          </div>
        ))}
      </div>
    </section>
  );
}
