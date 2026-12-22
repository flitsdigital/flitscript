import { useEffect, useRef, useState, type ReactNode } from "react";
import { clock } from "../app/format";
import { api, AppError, must, supabase, type ClipRow } from "../data/db";
import { invalidate } from "../data/queries";
import { newId } from "../engine/timeline";
import type { Word } from "../engine/types";
import { clipDuration, clipRow, inspect, originalKey, processClip, STAGE_LABEL, type Stage } from "../upload/jobs";
import { dropRecord, pickVideos } from "../upload/resume";
import { Button, Dialog, Progress } from "../ui/kit";
import { toast } from "../ui/toast";
import { useEditor } from "./context";

type Busy = { title: string; stage: Stage; progress: number; abort: AbortController };

/** Adding a second recording to a video, or swapping one for a new export of the same footage. */
export function useClipActions(): { add: () => void; replace: (clipId: string) => void; dialog: ReactNode } {
  const { state, project, change, scene } = useEditor();
  const [busy, setBusy] = useState<Busy | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => running.current && e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      running.current?.abort();
    };
  }, []);

  /** Uploads and prepares a file under a clip id of its own; nothing of it is left when it fails or is cancelled. */
  const store = async (title: string, options: { withTranscript: boolean; withThumb: boolean; check?: (duration: number) => void }) => {
    const picked = await pickVideos(false);
    if (!picked?.[0]) return null;
    const { file } = picked[0];
    const abort = new AbortController();
    running.current = abort;
    setBusy({ title, stage: "uploading", progress: 0, abort });
    const { workspace_id, id: videoId } = state.video;
    let row: ClipRow | null = null;
    try {
      const { meta, print } = await inspect(file);
      options.check?.(clipDuration(meta));
      row = await must(supabase.from("clips").insert(clipRow(workspace_id, videoId, file, meta, print, state.clips.length)).select().single());
      let words: Word[] = [];
      const clip = await processClip({
        clip: row,
        clientId: state.client.id,
        file,
        record: { videoId: row.id, key: originalKey(workspace_id, videoId, row.id, file.name) },
        withTranscript: options.withTranscript,
        withThumb: options.withThumb,
        report: (stage, progress) => setBusy((b) => b && { ...b, stage, progress }),
        onTranscript: async (w) => void (words = w),
        signal: abort.signal,
      });
      return { clip, words, duration: clipDuration(meta) };
    } catch (error) {
      abort.abort(); // whatever else is still running
      if (row) void api("storage", { workspaceId: workspace_id, action: "delete", what: "clip", id: row.id }).catch(console.warn);
      throw error;
    } finally {
      if (row) void dropRecord(row.id);
      running.current = null;
      setBusy(null);
      void invalidate("usage");
    }
  };

  const add = async () => {
    const made = await store("Clip toevoegen", { withTranscript: true, withThumb: false });
    if (!made) return;
    project.setClips([...project.state.clips, made.clip]);
    change(
      (d) => ({ ...d, words: [...d.words, ...made.words], edit: { ...d.edit, segments: [...d.edit.segments, { id: newId(), clipId: made.clip.id, in: 0, out: made.duration }] } }),
      { seek: scene.duration },
    );
    toast.success("De clip staat achteraan in de tijdlijn.");
  };

  /** Also in another tab or with a colleague: a running export reports every ten seconds. */
  const exporting = async () =>
    (
      await must(
        supabase
          .from("exports")
          .select("id, versions!inner(video_id)")
          .eq("versions.video_id", state.video.id)
          .in("status", ["queued", "running"])
          .gt("updated_at", new Date(Date.now() - 60_000).toISOString())
          .limit(1),
      )
    ).length > 0;

  const replace = async (clipId: string) => {
    if (await exporting()) throw new AppError("Er loopt nog een export van deze video. Vervang het bestand als die klaar is.");
    const old = state.clips.find((c) => c.id === clipId)!;
    const used = Math.max(...project.state.versions.flatMap((v) => v.edit.segments.filter((s) => s.clipId === clipId).map((s) => s.out)), 0);
    const made = await store("Bronbestand vervangen", {
      withTranscript: false,
      withThumb: old.position === 0,
      check: (duration) => {
        if (duration < used - 0.1) throw new AppError(`De nieuwe video (${clock(duration)}) is korter dan wat je ervan gebruikt (${clock(used)}). Knip dat stuk eerst weg.`);
      },
    });
    if (!made) return;
    // The recording keeps its id, so words and cuts still point at it; only the files behind it change.
    const { original_key, proxy_key, proxy_size, strip_key, meta, fingerprint, size, name } = made.clip;
    await must(supabase.from("clips").delete().eq("id", made.clip.id));
    const updated = await must(supabase.from("clips").update({ original_key, proxy_key, proxy_size, strip_key, meta, fingerprint, size, name }).eq("id", clipId).select().single());
    project.setClips(project.state.clips.map((c) => (c.id === clipId ? updated : c)));
    // An export that started meanwhile still reads the old files; the next replacement clears them.
    if (!(await exporting())) void api("storage", { workspaceId: state.video.workspace_id, action: "prune", videoId: state.video.id }).catch(console.warn);
    void invalidate("videos");
    toast.success("Het bronbestand is vervangen. Knippen en captions zijn hetzelfde gebleven.");
  };

  return {
    add: () => void add().catch(toast.error),
    replace: (id) => void replace(id).catch(toast.error),
    dialog: (
      <Dialog
        open={!!busy}
        onClose={() => {}}
        title={busy?.title ?? ""}
        description="Laat dit venster open tot het klaar is."
        footer={<Button onClick={() => busy?.abort.abort()}>Annuleren</Button>}
      >
        {busy && (
          <div className="flex flex-col gap-2">
            <div className="flex justify-between">
              <span className="text-dim">{STAGE_LABEL[busy.stage]}</span>
              <span className="text-muted">{Math.round(busy.progress * 100)}%</span>
            </div>
            <Progress value={busy.progress} />
          </div>
        )}
      </Dialog>
    ),
  };
}
