import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { IconButton, Popover, Progress } from "../ui/kit";
import { cancelExport, statusOf, useExportJobs } from "./queue";

/** How far the exports of this tab are. Shows nothing when there are none. */
export function ExportStatus() {
  const jobs = useExportJobs();
  const [first, ...waiting] = jobs;
  if (!first) return null;
  return (
    <Popover
      align="end"
      keepFocus
      className="w-[340px] p-4"
      trigger={
        <button type="button" title="Status van je exports" className="press enter flex h-[34px] w-[168px] shrink-0 flex-col justify-center gap-1.5 rounded-lg px-2.5 hover:bg-active data-[state=open]:bg-active">
          <span className="flex justify-between gap-2 text-xs leading-none whitespace-nowrap tabular-nums">
            <span>{statusOf(first)}</span>
            {waiting.length > 0 && <span className="text-muted">+{waiting.length}</span>}
          </span>
          <Progress value={first.progress} label={`${first.title} exporteren`} className="w-full" />
        </button>
      }
    >
      <div className="flex items-baseline justify-between pb-3">
        <h2 className="font-semibold">Exports</h2>
        <Link to="/exports" className="text-[13px] text-muted hover:text-ink">
          Alle exports
        </Link>
      </div>
      <ul className="scroll flex max-h-80 flex-col gap-4">
        {jobs.map((job) => (
          <li key={job.id} className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-[13px] font-medium">{job.title}</span>
              <Progress value={job.progress} label={`${job.title} exporteren`} />
              <span className="text-xs text-muted tabular-nums">{statusOf(job)}</span>
            </div>
            <IconButton label="Annuleren" onClick={() => cancelExport(job.id)}>
              <X />
            </IconButton>
          </li>
        ))}
      </ul>
      <p className="pt-3 text-xs text-faint">Laat dit tabblad open tot alles klaar is.</p>
    </Popover>
  );
}
