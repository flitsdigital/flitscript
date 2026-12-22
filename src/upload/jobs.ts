import { useEffect, useReducer, useSyncExternalStore } from "react";
import { searchText, applyRefinement } from "../engine/edits";
import { closestFormat } from "../engine/scene";
import { newId } from "../engine/timeline";
import { emptyEdit, type Word } from "../engine/types";
import { api, AppError, must, supabase, toMessage, type Client, type ClipRow, type Video } from "../data/db";
import { putFile, readFile, uploadLarge } from "../data/files";
import { createVersion, invalidate, loadGlossary, type Usage } from "../data/queries";
import type { Json } from "../data/schema";
import { fingerprint, fingerprintMismatches, type Fingerprint } from "../media/fingerprint";
import { extractSpeech, prepare, type Speech } from "../media/prepare";
import { probe, type VideoMeta } from "../media/probe";
import type { SpokenWord } from "../../server/transcription";
import { dropRecord, loadRecord, openHandle, pickVideos, saveRecord, type Picked, type ResumeRecord } from "./resume";

const MAX_MINUTES = 30;
export type Stage = "uploading" | "processing" | "transcribing";
export const STAGE_LABEL: Record<Stage, string> = { uploading: "Uploaden", processing: "Klaarmaken", transcribing: "Uitschrijven" };

/* ---------------------------------------------------------------- one clip */

/** Checks a file before anything is stored, with a message that says what to do about it. */
export async function inspect(file: File): Promise<{ meta: VideoMeta; print: Fingerprint }> {
  const meta = await probe(file).catch((error: unknown) => {
    throw new AppError(error instanceof Error && error.message ? error.message : "Dit bestand kan niet worden gelezen.");
  });
  if (!meta.canDecode) throw new AppError(`Deze browser kan ${meta.codec === "prores" ? "ProRes" : `deze video (${meta.codec})`} niet afspelen. Exporteer hem als H.264 of HEVC.`);
  if (meta.duration - meta.startTime > MAX_MINUTES * 60) throw new AppError(`Een video mag maximaal ${MAX_MINUTES} minuten duren.`);
  return { meta, print: await fingerprint(file, meta.duration) };
}

export const clipDuration = (meta: VideoMeta) => meta.duration - meta.startTime;

/** Speech to words, then a spelling check with the client's glossary. Without the check the transcript stands as heard. */
export async function transcribe({ audio, offset }: Speech, clip: { id: string; workspace_id: string }, clientId: string, seconds: number, signal: AbortSignal): Promise<Word[]> {
  if (!audio) return [];
  const glossary = await loadGlossary(clientId);
  const form = new FormData();
  form.set("workspaceId", clip.workspace_id);
  form.set("seconds", String(seconds));
  form.set("audio", audio);
  for (const term of glossary) form.append("keyterms", term);
  const { words: spoken } = await api<{ words: SpokenWord[] }>("transcribe", form, signal);
  const words = spoken.map((w, i): Word => ({ ...w, id: `${clip.id.slice(0, 8)}-${newId().slice(0, 3)}${i}`, clipId: clip.id, start: w.start + offset, end: w.end + offset }));
  if (!words.length) return words;
  try {
    const refinement = await api<Parameters<typeof applyRefinement>[1]>("refine", { workspaceId: clip.workspace_id, words: words.map(({ id, text }) => ({ id, text })), glossary }, signal);
    return applyRefinement(words, refinement);
  } catch (error) {
    if (signal.aborted) throw error;
    console.warn("Controleronde overgeslagen", error);
    return words;
  }
}

type ClipTask = {
  clip: ClipRow;
  clientId: string;
  /** Needed until the original and the light copy are stored. */
  file: File | null;
  record: ResumeRecord;
  withTranscript: boolean;
  withThumb: boolean;
  report: (stage: Stage, progress: number) => void;
  onTranscript: (words: Word[]) => Promise<void>;
  signal: AbortSignal;
};

const extension = (name: string) => /\.(\w{1,5})$/.exec(name)?.[1]?.toLowerCase() ?? "mp4";
export const originalKey = (workspaceId: string, videoId: string, clipId: string, fileName: string) => `${workspaceId}/v/${videoId}/${clipId}-${newId()}-origineel.${extension(fileName)}`;

/** Everything one recording needs, side by side: original, light copy, timeline strip and transcript. Finished parts are skipped. */
export async function processClip({ clip, clientId, file, record, withTranscript, withThumb, report, onTranscript, signal }: ClipTask): Promise<ClipRow> {
  const meta = clip.meta as unknown as VideoMeta;
  const folder = `${clip.workspace_id}/v/${clip.video_id}/`;
  const tag = `${clip.id}-${newId()}`;
  const part = { upload: clip.original_key ? 1 : 0, prepare: clip.proxy_key && clip.strip_key ? 1 : 0, transcript: !withTranscript };
  const update = () => {
    if (part.upload < 1) report("uploading", part.upload);
    else if (part.prepare < 1) report("processing", part.prepare);
    else if (!part.transcript) report("transcribing", 0.5);
  };
  update();

  const transcript = async (speech: Speech) => {
    if (!withTranscript) return;
    await onTranscript(await transcribe(speech, clip, clientId, clipDuration(meta), signal));
    part.transcript = true;
    update();
  };

  const original = async () => {
    if (clip.original_key) return clip.original_key;
    if (!file) throw new AppError("Kies het originele bestand opnieuw om verder te gaan.");
    await uploadLarge({
      key: record.key,
      file,
      uploadId: record.uploadId,
      onUploadId: (uploadId) => void saveRecord(Object.assign(record, { uploadId })),
      onProgress: (p) => ((part.upload = Math.min(p, 0.999)), update()),
      signal,
    });
    await must(supabase.from("clips").update({ original_key: record.key }).eq("id", clip.id));
    part.upload = 1;
    update();
    return record.key;
  };

  const light = async () => {
    if (clip.proxy_key && clip.strip_key) {
      if (withTranscript) await transcript(await extractSpeech(await readFile(clip.proxy_key), signal));
      return { proxy_key: clip.proxy_key, proxy_size: clip.proxy_size, strip_key: clip.strip_key };
    }
    if (!file) throw new AppError("Kies het originele bestand opnieuw om verder te gaan.");
    let spoken: Promise<void> = Promise.resolve();
    const { proxy, thumb, strip, discard } = await prepare(file, meta, {
      onSpeech: (speech) => {
        spoken = transcript(speech);
        spoken.catch(() => {}); // awaited below; this keeps an early failure from being reported twice
      },
      onProgress: (p) => ((part.prepare = p * 0.9), update()),
      signal,
    });
    const keys = { proxy_key: `${folder}${tag}-proxy.mp4`, proxy_size: proxy.size, strip_key: `${folder}${tag}-strip.json` };
    const thumbKey = `${folder}${tag}-thumb.jpg`;
    const stored = Promise.all([
      uploadLarge({ key: keys.proxy_key, file: proxy, onUploadId: () => {}, onProgress: (p) => ((part.prepare = 0.9 + p * 0.09), update()), signal }),
      putFile(keys.strip_key, new Blob([JSON.stringify(strip)], { type: "application/json" }), signal),
      withThumb && putFile(thumbKey, thumb, signal),
    ]);
    await stored.finally(discard);
    await must(supabase.from("clips").update(keys).eq("id", clip.id));
    if (withThumb) await must(supabase.from("videos").update({ thumb_key: thumbKey }).eq("id", clip.video_id));
    part.prepare = 1;
    update();
    await spoken;
    return keys;
  };

  const [original_key, keys] = await Promise.all([original(), light()]);
  return { ...clip, original_key, ...keys };
}

/** The row for a recording, before its files are there. */
export const clipRow = (workspaceId: string, videoId: string, file: File, meta: VideoMeta, print: Fingerprint, position = 0) => ({
  id: crypto.randomUUID() as string,
  workspace_id: workspaceId,
  video_id: videoId,
  position,
  name: file.name,
  size: file.size,
  meta: meta as unknown as Json,
  fingerprint: print as unknown as Json,
});

/* ---------------------------------------------------------------- background jobs */

export type Job = { videoId: string; title: string; client: string; stage: Stage; progress: number; waiting: boolean };
let jobs: readonly Job[] = [];
const listeners = new Set<() => void>();
const aborts = new Map<string, AbortController>();
function setJobs(next: readonly Job[]) {
  jobs = next;
  for (const l of listeners) l();
}
const patchJob = (videoId: string, patch: Partial<Job>) => setJobs(jobs.map((j) => (j.videoId === videoId ? { ...j, ...patch } : j)));

/** Uploads running in this tab. */
export const useJobs = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => jobs,
  );
export const hasJobs = () => jobs.length > 0;
export const cancelJob = (videoId: string) => aborts.get(videoId)?.abort();
/** For signing out: the next person in this tab should not find them. */
export function stopJobs() {
  for (const abort of aborts.values()) abort.abort();
  setJobs([]);
}

// Two at a time: more would only make all of them slower.
let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((resolve) => queue.push(resolve));
  running++;
  try {
    return await run();
  } finally {
    running--;
    queue.shift()?.();
  }
}

const BEAT = 10_000;
/** Runs a video to the end and keeps its row up to date, so colleagues see it too. */
async function runVideo(video: Pick<Video, "id" | "title" | "thumb_key" | "workspace_id" | "client_id">, client: string, clip: ClipRow, file: File | null, record: ResumeRecord) {
  if (aborts.has(video.id)) return;
  const abort = new AbortController();
  aborts.set(video.id, abort);
  setJobs([...jobs, { videoId: video.id, title: video.title, client, stage: "uploading", progress: 0, waiting: true }]);

  let state: { stage: Stage; progress: number } = { stage: "uploading", progress: 0 };
  let sent = 0;
  const push = () => {
    sent = Date.now();
    void supabase.from("videos").update({ status: state.stage, progress: state.progress, error: null }).eq("id", video.id).then(({ error }) => error && console.warn(error));
  };
  const beat = setInterval(push, BEAT);
  try {
    await slot(async () => {
      abort.signal.throwIfAborted();
      patchJob(video.id, { waiting: false });
      const { data: transcript } = await supabase.from("transcripts").select("video_id").eq("video_id", video.id).maybeSingle();
      await processClip({
        clip,
        clientId: video.client_id,
        file,
        record,
        withTranscript: !transcript,
        withThumb: !video.thumb_key,
        signal: abort.signal,
        report: (stage, progress) => {
          const changed = stage !== state.stage;
          state = { stage, progress };
          patchJob(video.id, state);
          if (changed || Date.now() - sent > 2500) push();
        },
        onTranscript: async (words) => {
          await must(supabase.from("transcripts").upsert({ video_id: video.id, workspace_id: video.workspace_id, words: words as unknown as Json, search_text: searchText(words) }));
        },
      });
    });
    clearInterval(beat);
    await must(supabase.from("videos").update({ status: "ready", progress: 1, error: null }).eq("id", video.id));
    await dropRecord(video.id);
  } catch (error) {
    clearInterval(beat);
    const canceled = abort.signal.aborted;
    // When one part fails the others are still running, and would report over the error.
    abort.abort();
    if (!canceled) {
      console.error(error);
      await supabase.from("videos").update({ status: "error", error: toMessage(error) }).eq("id", video.id);
    }
  } finally {
    aborts.delete(video.id);
    setJobs(jobs.filter((j) => j.videoId !== video.id));
    void invalidate("videos", "clients", "usage");
  }
}

const titleOf = (fileName: string) => fileName.replace(/\.\w+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 200) || "Nieuwe video";

/** Creates the video and starts working on it. Returns once the rows exist; the rest goes on in the background. */
export async function startUpload(client: Pick<Client, "id" | "name" | "workspace_id" | "default_style_id">, { file, handle }: Picked): Promise<string> {
  const workspace_id = client.workspace_id;
  const { meta, print } = await inspect(file);
  const usage = (await must(supabase.rpc("workspace_usage", { ws: workspace_id }))) as unknown as Usage;
  if (!usage.active) throw new AppError(usage.plan === "trial" ? "Je proefperiode is afgelopen. Kies een abonnement bij Instellingen." : "Je abonnement is niet actief. Bekijk het bij Instellingen.");
  if (usage.bytesUsed + file.size > usage.bytesLimit) throw new AppError("De opslag van je werkruimte is vol. Verwijder oude video's of kies een groter abonnement.");

  const duration = clipDuration(meta);
  const video = await must(supabase.from("videos").insert({ workspace_id, client_id: client.id, title: titleOf(file.name), duration }).select().single());
  try {
    const clip = await must(supabase.from("clips").insert(clipRow(workspace_id, video.id, file, meta, print)).select().single());
    await createVersion({
      workspace_id,
      video_id: video.id,
      name: "Lang",
      format: closestFormat(meta),
      caption_style_id: client.default_style_id,
      edit: emptyEdit([{ id: newId(), clipId: clip.id, in: 0, out: duration }]) as unknown as Json,
      duration,
    });
    const record: ResumeRecord = { videoId: video.id, key: originalKey(workspace_id, video.id, clip.id, file.name), handle };
    await saveRecord(record);
    void runVideo(video, client.name, clip, file, record);
  } catch (error) {
    await supabase.from("videos").delete().eq("id", video.id);
    throw error;
  }
  void invalidate("clients", "videos");
  return video.id;
}

/** Status comes from whichever browser is uploading; silence means that tab was closed. */
export const isStalled = (video: Pick<Video, "status" | "updated_at">) => video.status !== "ready" && video.status !== "error" && Date.now() - Date.parse(video.updated_at) > BEAT * 4;
/** Silence changes no data, so nothing would draw again: look at the clock now and then. */
export function useStalledCheck() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, BEAT);
    return () => clearInterval(timer);
  }, []);
}

/** Continues an upload that stopped or failed. Asks for the file only when it is still needed. Must run in a click. */
export async function resumeUpload(video: Video, client: string): Promise<void> {
  if (aborts.has(video.id)) return;
  const record = await loadRecord(video.id);
  const clip = await must(supabase.from("clips").select("*").eq("video_id", video.id).order("position").limit(1).maybeSingle());
  if (!clip) throw new AppError("Van deze video is niets bewaard. Verwijder hem en upload hem opnieuw.");
  let file: File | null = null;
  let handle = record?.handle;
  if (!clip.original_key || !clip.proxy_key || !clip.strip_key) {
    file = await openHandle(handle);
    if (!file) {
      const picked = (await pickVideos(false))?.[0];
      if (!picked) return;
      ({ file, handle } = picked);
    }
    const { print } = await inspect(file);
    const reasons = fingerprintMismatches(clip.fingerprint as unknown as Fingerprint, print);
    if (reasons.length) throw new AppError(`Dit lijkt niet hetzelfde bestand als "${clip.name}": ${reasons.join(", ")}.`);
  }
  const next: ResumeRecord = { videoId: video.id, key: record?.key ?? originalKey(video.workspace_id, video.id, clip.id, clip.name), uploadId: record?.uploadId, handle };
  await saveRecord(next);
  void runVideo(video, client, clip, file, next);
}

if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (e) => {
    if (hasJobs()) e.preventDefault();
  });
