import { AppError, must, supabase, toMessage, type Client, type ClipRow, type Video } from "../data/db";
import { invalidate } from "../data/queries";
import type { Json } from "../data/schema";
import { carryHidden, searchText } from "../engine/edits";
import { totalDuration } from "../engine/timeline";
import { same } from "../engine/same";
import { versionEditSchema, type EditorDoc, type Format, type VersionEdit, type Word } from "../engine/types";

export type Version = { id: string; name: string; position: number; rev: number; format: Format; styleId: string | null; linkCuts: boolean; edit: VersionEdit };
export type SaveState = "ok" | "failed" | "conflict";
export type ProjectState = { video: Video; client: Client; clips: ClipRow[]; words: Word[]; versions: Version[]; save: SaveState };
type SnapshotData = Pick<Version, "format" | "styleId" | "edit">;
export type Snapshot = SnapshotData & { id: string; at: string; by: string | null };

const VERSION = "id, name, position, rev, format, caption_style_id, link_cuts, edit";
type VersionColumns = { id: string; name: string; position: number; rev: number; format: string; caption_style_id: string | null; link_cuts: boolean; edit: Json };
const toVersion = (row: VersionColumns): Version => ({
  id: row.id,
  name: row.name,
  position: row.position,
  rev: row.rev,
  format: row.format as Format,
  styleId: row.caption_style_id,
  linkCuts: row.link_cuts,
  edit: versionEditSchema.parse(row.edit),
});
const json = (value: unknown) => value as Json;

const SAVE_AFTER = 800;
const RETRY_AFTER = 5000;
const SNAPSHOT_EVERY = 10 * 60_000;

/**
 * One open video: what is on screen, and getting it to the database. Every save says which revision it is based on, so
 * work from a second tab or a colleague is never overwritten silently.
 */
export class Project {
  private listeners = new Set<() => void>();
  private dirty = new Set<string>();
  private wordsDirty = false;
  /** What the database has, for the history. */
  private stored = new Map<string, SnapshotData>();
  private snapshotAt = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;

  private constructor(
    public state: ProjectState,
    private wordsRev: number,
  ) {
    for (const v of state.versions) this.stored.set(v.id, v);
  }

  static async load(videoId: string): Promise<Project> {
    const [video, clips, transcript, versions] = await Promise.all([
      must(supabase.from("videos").select("*, client:clients!inner(*)").eq("id", videoId).maybeSingle()),
      must(supabase.from("clips").select("*").eq("video_id", videoId).order("position")),
      must(supabase.from("transcripts").select("words, rev").eq("video_id", videoId).maybeSingle()),
      must(supabase.from("versions").select(VERSION).eq("video_id", videoId).order("position").order("created_at")),
    ]);
    if (!video) throw new AppError("Deze video bestaat niet meer.");
    const { client, ...row } = video;
    return new Project({ video: row, client, clips, words: (transcript?.words ?? []) as unknown as Word[], versions: versions.map(toVersion), save: "ok" }, transcript?.rev ?? 0);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  private set(patch: Partial<ProjectState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  patchVersion(id: string, patch: Partial<Version>) {
    this.set({ versions: this.state.versions.map((v) => (v.id === id ? { ...v, ...patch } : v)) });
  }
  setClips(clips: ClipRow[]) {
    this.set({ clips });
  }

  get unsaved() {
    return this.dirty.size > 0 || this.wordsDirty || !!this.saving;
  }

  /* -------------------------------------------------------------- saving */

  setDoc(id: string, doc: EditorDoc) {
    const version = this.state.versions.find((v) => v.id === id);
    if (!version) return;
    const wordsChanged = doc.words !== this.state.words;
    const changed = doc.edit !== version.edit || doc.format !== version.format || doc.styleId !== version.styleId || doc.linkCuts !== version.linkCuts;
    if (!wordsChanged && !changed) return;
    if (changed) this.dirty.add(id);
    if (wordsChanged) this.wordsDirty = true;
    // The words are shared: what another version hides has to stay hidden when they are split or merged here.
    const versions = this.state.versions.map((v) => {
      const hiddenWordIds = v.id === id ? v.edit.hiddenWordIds : carryHidden(v.edit.hiddenWordIds, this.state.words, doc.words);
      if (hiddenWordIds === v.edit.hiddenWordIds) return v;
      this.dirty.add(v.id);
      return { ...v, edit: { ...v.edit, hiddenWordIds } };
    });
    this.state = { ...this.state, words: doc.words, versions };
    this.patchVersion(id, { edit: doc.edit, format: doc.format, styleId: doc.styleId, linkCuts: doc.linkCuts });
    if (this.state.save === "conflict") return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER);
  }

  /** Saves everything that is waiting. Resolves when nothing is left, or when it failed (see `state.save`). */
  flush = async (): Promise<void> => {
    clearTimeout(this.timer);
    while (this.unsaved && this.state.save !== "conflict") {
      this.saving ??= this.saveOnce().finally(() => (this.saving = null));
      await this.saving;
      if (this.state.save !== "ok") return;
    }
  };

  private async saveOnce() {
    const ids = [...this.dirty];
    const words = this.wordsDirty ? this.state.words : null;
    let wordsSaved = false;
    this.dirty.clear();
    this.wordsDirty = false;
    try {
      if (words) {
        const table = supabase.from("transcripts");
        const row = await one(
          table.update({ words: json(words), search_text: searchText(words) }).eq("video_id", this.state.video.id).eq("rev", this.wordsRev).select("rev"),
          () => table.select("rev, words").eq("video_id", this.state.video.id),
          { words },
        );
        this.wordsRev = row.rev;
        wordsSaved = true;
      }
      while (ids.length) {
        await this.saveVersion(ids[0]!);
        ids.shift();
      }
      if (this.state.save !== "ok") this.set({ save: "ok" });
      void invalidate("videos");
    } catch (error) {
      for (const id of ids) this.dirty.add(id);
      if (words && !wordsSaved) this.wordsDirty = true;
      if (error instanceof Conflict) return this.set({ save: "conflict" });
      console.error(error);
      this.set({ save: "failed" });
      this.timer = setTimeout(() => void this.flush(), RETRY_AFTER);
    }
  }

  private async saveVersion(id: string) {
    const v = this.state.versions.find((x) => x.id === id);
    if (!v) return;
    const mine = { edit: json(v.edit), format: v.format, caption_style_id: v.styleId, link_cuts: v.linkCuts };
    const table = supabase.from("versions");
    const row = await one(
      table.update({ ...mine, duration: totalDuration(v.edit.segments) }).eq("id", id).eq("rev", v.rev).select("rev"),
      () => table.select("rev, edit, format, caption_style_id, link_cuts").eq("id", id),
      mine,
    );
    this.patchVersion(id, { rev: row.rev });
    // The first save of a session and then every ten minutes keeps how it was, so there is always a way back.
    const before = this.stored.get(id);
    this.stored.set(id, v);
    if (before && Date.now() - (this.snapshotAt.get(id) ?? 0) > SNAPSHOT_EVERY) {
      this.snapshotAt.set(id, Date.now());
      const data = { edit: before.edit, format: before.format, styleId: before.styleId };
      const { error } = await supabase.from("version_snapshots").insert({ workspace_id: this.state.video.workspace_id, version_id: id, data: json(data) });
      if (error) console.warn("Geschiedenis niet bewaard", error);
    }
  }

  async history(versionId: string): Promise<Snapshot[]> {
    const rows = await must(supabase.from("version_snapshots").select("id, data, created_at, by:profiles(name)").eq("version_id", versionId).order("created_at", { ascending: false }).limit(50));
    return rows.map((r) => {
      const data = r.data as unknown as SnapshotData;
      return { id: r.id, at: r.created_at, by: r.by?.name ?? null, format: data.format, styleId: data.styleId, edit: versionEditSchema.parse(data.edit) };
    });
  }

  /* -------------------------------------------------------------- versions */

  private freeName(base: string) {
    const names = new Set(this.state.versions.map((v) => v.name));
    const stem = base.replace(/ \d+$/, "").slice(0, 74);
    for (let n = 2; ; n++) if (!names.has(`${stem} ${n}`)) return `${stem} ${n}`;
  }
  /** A new version as a copy of how `id` looks now. */
  async copyVersion(id: string): Promise<Version> {
    const v = this.state.versions.find((x) => x.id === id)!;
    const position = Math.max(...this.state.versions.map((x) => x.position)) + 1;
    const row = await must(
      supabase
        .from("versions")
        .insert({
          workspace_id: this.state.video.workspace_id,
          video_id: this.state.video.id,
          name: this.freeName(v.name),
          position,
          format: v.format,
          caption_style_id: v.styleId,
          link_cuts: v.linkCuts,
          edit: json(v.edit),
          duration: totalDuration(v.edit.segments),
        })
        .select(VERSION)
        .single(),
    );
    const copy = toVersion(row);
    this.stored.set(copy.id, copy);
    this.set({ versions: [...this.state.versions, copy] });
    void invalidate("videos");
    return copy;
  }
  /** Copies of everything that could not be saved, and of the version that is open. Returns the copy of that one. */
  async copyUnsaved(openId: string): Promise<Version> {
    for (const id of this.dirty) if (id !== openId) await this.copyVersion(id);
    return this.copyVersion(openId);
  }
  async renameVersion(id: string, name: string) {
    await this.flush();
    const v = this.state.versions.find((x) => x.id === id);
    if (!v || !name.trim() || v.name === name.trim()) return;
    const table = supabase.from("versions");
    const mine = { name: name.trim() };
    const renaming = one(table.update(mine).eq("id", id).eq("rev", v.rev).select("rev"), () => table.select("rev, name").eq("id", id), mine).then((row) => this.patchVersion(id, { ...mine, rev: row.rev }));
    // Saves wait for it, or they would still name the old revision.
    this.saving = renaming.catch(() => {}).finally(() => (this.saving = null));
    await renaming;
    void invalidate("videos");
  }
  async deleteVersion(id: string) {
    this.dirty.delete(id);
    await must(supabase.from("versions").delete().eq("id", id));
    this.set({ versions: this.state.versions.filter((v) => v.id !== id) });
    void invalidate("videos");
  }
  async renameVideo(title: string) {
    const name = title.trim();
    if (!name || name === this.state.video.title) return;
    await must(supabase.from("videos").update({ title: name }).eq("id", this.state.video.id));
    this.set({ video: { ...this.state.video, title: name } });
    void invalidate("videos");
  }
}

class Conflict extends AppError {
  constructor() {
    super("Iemand anders heeft dit net aangepast.");
  }
}
type Rows<T> = PromiseLike<{ data: T[] | null; error: unknown }>;
/**
 * The updated row, or a conflict when the revision had moved on. Unless what is there now is exactly `mine`: then an
 * earlier try did arrive and only its answer got lost.
 */
async function one(update: Rows<{ rev: number }>, current: () => Rows<{ rev: number } & Record<string, unknown>>, mine: Record<string, unknown>): Promise<{ rev: number }> {
  const { data, error } = await update;
  if (error) throw new AppError(toMessage(error), { cause: error });
  if (data?.[0]) return data[0];
  const now = await current();
  if (now.error) throw new AppError(toMessage(now.error), { cause: now.error });
  const row = now.data?.[0];
  if (!row || !Object.entries(mine).every(([key, value]) => same(value, row[key]))) throw new Conflict();
  return row;
}
