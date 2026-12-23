import { canEncodeVideo } from "mediabunny";
import { useSyncExternalStore } from "react";
import { bytes, clock } from "../app/format";
import { AppError, must, supabase, toMessage, type ClipRow } from "../data/db";
import { downloadFile, freshFileUrl, putFile, saveAs, uploadLarge } from "../data/files";
import { invalidate, loadStyles } from "../data/queries";
import type { Json } from "../data/schema";
import { exportName, resolutionLabel, resolutionsFor, toSrt, toVtt } from "../engine/output";
import { DEFAULT_STYLE } from "../engine/presets";
import { buildScene, frameSize, type SceneInput } from "../engine/scene";
import { versionStyle } from "../engine/edits";
import { versionEditSchema, type Format, type Word } from "../engine/types";
import { loadClientFonts, withKnownFont } from "../fonts/client-fonts";
import { ensureFont, fontSource } from "../fonts/fonts";
import type { VideoMeta } from "../media/probe";
import { tidyScratch } from "../media/scratch";
import { exportReady, toast } from "../ui/toast";
import { bitrateFor, canCopySound, extensionFor, mainClip, type ExportSettings } from "./plan";
import { render } from "./render";

export type ExportJob = { id: string; workspaceId: string; versionId: string; title: string; client: string; status: "queued" | "running" | "saving"; progress: number; secondsLeft: number | null };

let jobs: readonly ExportJob[] = [];
const listeners = new Set<() => void>();
const aborts = new Map<string, AbortController>();
function setJobs(next: readonly ExportJob[]) {
  jobs = next;
  for (const l of listeners) l();
}
const patchJob = (id: string, patch: Partial<ExportJob>) => setJobs(jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)));

/** Exports running or waiting in this tab. */
export const useExportJobs = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => jobs,
  );
export const useActiveExports = () => useExportJobs().length;
export function cancelExport(id: string): void {
  aborts.get(id)?.abort();
  if (jobs.find((j) => j.id === id)?.status !== "queued") return;
  // Its turn may be minutes away.
  setJobs(jobs.filter((j) => j.id !== id));
  void supabase.from("exports").update({ status: "canceled" }).eq("id", id).then(() => invalidate("exports"));
}
/** For signing out: the next person in this tab should not find them. */
export function stopExports(): void {
  for (const abort of aborts.values()) abort.abort();
  setJobs([]);
}

/* ---------------------------------------------------------------- what to export */

type Clip = Omit<ClipRow, "meta"> & { meta: VideoMeta };
type Work = { id: string; workspaceId: string; videoId: string; video: string; version: string; fileName: string; settings: ExportSettings; scene: SceneInput; clips: Clip[] };

/** Puts versions in the queue as they are saved now; later edits don't change an export that is waiting. */
export async function exportVersions(versionIds: readonly string[], settings: ExportSettings): Promise<void> {
  const rows = await must(supabase.from("versions").select("*, video:videos!inner(id, title, client:clients!inner(*))").in("id", [...versionIds]).order("position"));
  if (!rows.length) throw new AppError("Deze versie bestaat niet meer.");
  const { video } = rows[0]!;
  const { client } = video;
  const [clipRows, transcript, styles] = await Promise.all([
    must(supabase.from("clips").select("*").eq("video_id", video.id)),
    must(supabase.from("transcripts").select("words").eq("video_id", video.id).maybeSingle()),
    loadStyles(client.id),
    loadClientFonts(client.id),
  ]);
  const clips = clipRows.map((c) => ({ ...c, meta: c.meta as unknown as VideoMeta }));
  const work: Work[] = rows.map((v) => {
    const edit = versionEditSchema.parse(v.edit);
    const base = (styles.find((s) => s.id === v.caption_style_id) ?? styles.find((s) => s.id === client.default_style_id))?.config ?? DEFAULT_STYLE;
    const style = withKnownFont(versionStyle(base, edit));
    const { meta } = mainClip(clips, edit.segments);
    const options = resolutionsFor(meta);
    const short = Math.min(settings.short, options.at(-1)!);
    const format = v.format as Format;
    if (settings.kind === "mp4" && clips.some((c) => !c.original_key && edit.segments.some((s) => s.clipId === c.id))) throw new AppError("Een opname is nog niet helemaal geüpload.");
    return {
      id: crypto.randomUUID(),
      workspaceId: v.workspace_id,
      videoId: video.id,
      video: video.title,
      version: v.name,
      settings: { ...settings, short },
      scene: { words: (transcript?.words ?? []) as unknown as Word[], edit, format, style },
      clips,
      fileName: exportName({ client: client.name, video: video.title, version: v.name, format, short, captions: settings.captions, extension: extensionFor(clips, edit.segments, settings.kind) }),
    };
  });
  await must(
    supabase.from("exports").insert(work.map((w, i) => ({ id: w.id, workspace_id: w.workspaceId, version_id: rows[i]!.id, title: `${w.video} · ${w.version}`, settings: w.settings as unknown as Json, file_name: w.fileName }))),
  );
  for (const w of work) aborts.set(w.id, new AbortController());
  setJobs([...jobs, ...work.map((w, i): ExportJob => ({ id: w.id, workspaceId: w.workspaceId, versionId: rows[i]!.id, title: `${w.video} · ${w.version}`, client: client.name, status: "queued", progress: 0, secondsLeft: null }))]);
  beat ??= setInterval(report, BEAT);
  void invalidate("exports");
  for (const w of work) chain = chain.then(() => perform(w));
}

/* ---------------------------------------------------------------- one at a time */

// The encoder is one piece of hardware: two exports side by side are both slower.
let chain: Promise<void> = Promise.resolve();
const BEAT = 10_000;
let beat: ReturnType<typeof setInterval> | undefined;
/** Keeps the rows of everything in this tab fresh, waiting ones too: silence means the tab was closed. */
function report() {
  if (!jobs.length) return (clearInterval(beat), (beat = undefined));
  for (const j of jobs) void supabase.from("exports").update({ progress: j.status === "saving" ? 1 : j.progress }).eq("id", j.id).then(({ error }) => error && console.warn(error));
}

async function perform(work: Work): Promise<void> {
  const { id } = work;
  const abort = aborts.get(id)!;
  const save = (patch: { status?: string; progress?: number; error?: string | null; r2_key?: string; size?: number }) => must(supabase.from("exports").update(patch).eq("id", id));
  let discard = () => {};
  try {
    abort.signal.throwIfAborted();
    patchJob(id, { status: "running" });
    await save({ status: "running" });
    const { file, discard: drop } = await produce(work, abort.signal, (progress, secondsLeft) => patchJob(id, { progress, secondsLeft }));
    discard = drop;

    // Ready to use now; keeping it for later goes on in the background.
    let stored: string | null = null;
    const download = () => {
      if (stored) return void downloadFile(stored, work.fileName);
      const url = URL.createObjectURL(file);
      saveAs(url, work.fileName);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
    exportReady({ title: `${work.version} is klaar`, detail: [work.video, work.settings.kind === "mp4" ? resolutionLabel(work.settings.short) : work.settings.kind.toUpperCase(), bytes(file.size)].join(" · "), onDownload: download });

    patchJob(id, { status: "saving", progress: 0, secondsLeft: null });
    const key = `${work.workspaceId}/v/${work.videoId}/${id}-${work.fileName}`;
    try {
      if (file.size < 5e6) await putFile(key, file, abort.signal);
      else await uploadLarge({ key, file, onUploadId: () => {}, onProgress: (p) => patchJob(id, { progress: p }), signal: abort.signal });
    } catch (error) {
      if (abort.signal.aborted) throw error;
      // Keep the local copy: the notification can still hand it over.
      discard = () => {};
      throw new AppError(`De video is klaar, maar kon niet worden bewaard. Download hem via de melding. (${toMessage(error)})`, { cause: error });
    }
    await save({ status: "done", progress: 1, r2_key: key, size: file.size });
    stored = key;
    // A download that was just started still reads the local file.
    discard = () => void setTimeout(drop, 60_000);
  } catch (error) {
    const canceled = abort.signal.aborted;
    if (!canceled) {
      console.error(error);
      toast.error(`${work.version} exporteren is mislukt. ${toMessage(error)}`);
    }
    await save(canceled ? { status: "canceled" } : { status: "error", error: toMessage(error) }).catch(console.warn);
  } finally {
    discard();
    aborts.delete(id);
    setJobs(jobs.filter((j) => j.id !== id));
    void invalidate("exports", "usage");
  }
}

async function produce({ id, settings, scene, clips, fileName }: Work, signal: AbortSignal, report: (progress: number, secondsLeft: number | null) => void): Promise<{ file: File; discard: () => void }> {
  if (settings.kind !== "mp4") {
    const { blocks } = buildScene(scene);
    if (!blocks.length) throw new AppError("Deze versie heeft geen captions.");
    const text = settings.kind === "srt" ? toSrt(blocks) : toVtt(blocks);
    return { file: new File([text], fileName, { type: settings.kind === "srt" ? "application/x-subrip" : "text/vtt" }), discard: () => {} };
  }
  const { segments } = scene.edit;
  const used = clips.filter((c) => segments.some((s) => s.clipId === c.id));
  const { meta } = mainClip(clips, segments);
  const size = frameSize(scene.format, settings.short);
  const codecs = ["avc", "hevc"] as const;
  const possible = await Promise.all(codecs.map((c) => canEncodeVideo(c, { ...size, bitrate: bitrateFor(meta, size, settings.quality, c) })));
  const codec = codecs.find((_, i) => possible[i]);
  if (!codec) throw new AppError(`Deze computer kan geen video in ${resolutionLabel(settings.short)} maken. Kies een lagere resolutie.`);

  const { family, weight } = scene.style.font;
  await ensureFont(family, weight);
  const started = Date.now();
  const urls = await Promise.all(used.map((c) => freshFileUrl(c.original_key!)));
  return render(
    {
      file: `${id}.mp4`,
      scene,
      clips: used.map((c, i) => ({ id: c.id, url: urls[i]!, size: c.size, meta: c.meta })),
      fonts: [fontSource(family, weight)],
      size,
      codec,
      bitrate: bitrateFor(meta, size, settings.quality, codec),
      fps: meta.timing.averageFps || 30,
      captions: settings.captions,
      copySound: canCopySound(clips, segments),
    },
    (p) => {
      const elapsed = (Date.now() - started) / 1000;
      report(p, p > 0.03 && elapsed > 1 ? (elapsed / p) * (1 - p) : null);
    },
    signal,
  );
}

/** "43% · nog 1:20"; the time follows once it can be said. */
export function statusOf({ status, progress, secondsLeft: left }: ExportJob): string {
  if (status === "queued") return "Wacht";
  const done = `${Math.floor(progress * 100)}%`;
  if (status === "saving") return `Bewaren · ${done}`;
  return left === null ? `Exporteren · ${done}` : `${done} · nog ${left < 60 ? `${Math.max(1, Math.round(left))} sec` : clock(left)}`;
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (jobs.length) e.preventDefault();
  });
  tidyScratch().catch(console.warn);
}
