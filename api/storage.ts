import { z } from "zod";
import { asAdmin, HttpError, requireActive, requireMember, route } from "../server/http.js";
import { partCount, partRange } from "../server/parts.js";
import { completeUpload, createUpload, deleteFiles, deletePrefix, listFiles, listParts, partUrl, putUrl, readUrl, StorageError } from "../server/storage.js";

const uuid = z.uuid();
/** <workspace>/v/<video>/<file> for everything of a video, <workspace>/m/<item>/<file> for the media library. */
const key = z.string().max(300).regex(/^[0-9a-f-]{36}\/[vm]\/[0-9a-f-]{36}\/[\w.-]+$/);
const uploadId = z.string().min(1).max(2000);
const part = z.number().int().min(1).max(10_000);
const size = z.number().int().min(1).max(50e9);

const body = z.intersection(
  z.object({ workspaceId: uuid }),
  z.discriminatedUnion("action", [
    z.object({ action: z.literal("create"), key, size, contentType: z.string().max(100) }),
    z.object({ action: z.literal("parts"), key, uploadId, parts: z.array(part).min(1).max(100) }),
    z.object({ action: z.literal("uploaded"), key, uploadId }),
    z.object({ action: z.literal("complete"), key, uploadId, parts: z.array(z.object({ part, etag: z.string().max(200) })).min(1).max(10_000) }),
    z.object({ action: z.literal("put"), key, size }),
    z.object({ action: z.literal("read"), files: z.array(z.object({ key, download: z.string().max(200).optional() })).min(1).max(200) }),
    z.object({ action: z.literal("delete"), what: z.enum(["video", "client", "media", "export", "clip"]), id: uuid }),
    z.object({ action: z.literal("prune"), videoId: uuid }),
  ]),
);

export const POST = route(async (request) => {
  const input = body.parse(await request.json().catch(() => null));
  const { db, usage } = await requireMember(request, input.workspaceId);
  const admin = asAdmin();
  const prefix = `${input.workspaceId}/`;
  const own = (k: string) => {
    if (!k.startsWith(prefix)) throw new HttpError(403, "Je hebt geen toegang tot dit bestand.");
    return k;
  };

  switch (input.action) {
    case "create":
    case "put": {
      requireActive(usage);
      const { data: fits, error } = await admin.rpc("reserve_file", { ws: input.workspaceId, file_key: own(input.key), file_size: input.size });
      if (error) throw error;
      if (!fits) throw new HttpError(402, "De opslag van je werkruimte is vol. Verwijder oude video's of kies een groter abonnement.");
      if (input.action === "put") return Response.json({ url: await putUrl(input.key, input.size) });
      return Response.json({ uploadId: await createUpload(input.key, input.contentType) });
    }
    case "parts": {
      const { data: file, error } = await admin.from("stored_files").select("size").eq("key", own(input.key)).maybeSingle();
      if (error) throw error;
      if (!file || input.parts.some((p) => p > partCount(file.size))) throw new HttpError(404, "Deze upload bestaat niet meer. Begin opnieuw.");
      return Response.json({ urls: await Promise.all(input.parts.map((p) => partUrl(input.key, input.uploadId, p, partRange(file.size, p).length))) });
    }
    case "uploaded": {
      try {
        return Response.json({ parts: await listParts(own(input.key), input.uploadId) });
      } catch (error) {
        // Storage throws unfinished uploads away after a week; the browser then starts over.
        if (error instanceof StorageError && error.status === 404) return Response.json({ parts: null });
        throw error;
      }
    }
    case "complete":
      await completeUpload(own(input.key), input.uploadId, input.parts);
      return Response.json({ ok: true });
    case "read":
      return Response.json({ urls: await Promise.all(input.files.map((f) => readUrl(own(f.key), f.download))) });
    case "delete": {
      // Rows first: a leftover file costs a fraction of a cent, a row without its file is a broken video.
      const prefixes: string[] = [];
      const keys: string[] = [];
      if (input.what === "client") {
        const [videos, media] = await Promise.all([db.from("videos").select("id").eq("client_id", input.id), db.from("media_items").select("id").eq("client_id", input.id)]);
        if (videos.error ?? media.error) throw videos.error ?? media.error;
        prefixes.push(...videos.data!.map((v) => `${prefix}v/${v.id}/`), ...media.data!.map((m) => `${prefix}m/${m.id}/`));
      } else if (input.what === "video" || input.what === "media") prefixes.push(`${prefix}${input.what === "video" ? "v" : "m"}/${input.id}/`);
      const table = ({ video: "videos", client: "clients", media: "media_items", export: "exports", clip: "clips" } as const)[input.what];
      const { data, error } = await db.from(table).delete().eq("id", input.id).eq("workspace_id", input.workspaceId).select();
      if (error) throw error;
      if (!data.length) throw new HttpError(404, "Dit is al verwijderd.");
      const row = data[0]!;
      // Members write this column themselves, so it only counts when it can be nothing but the file of this export.
      if ("r2_key" in row && input.what === "export" && key.safeParse(row.r2_key).success && row.r2_key.startsWith(prefix) && row.r2_key.includes(`/${row.id}-`)) keys.push(row.r2_key);
      if (input.what === "clip" && "video_id" in row) prefixes.push(`${prefix}v/${row.video_id}/${row.id}-`);
      for (const p of prefixes) await deletePrefix(p);
      await deleteFiles(keys);
      const forgotten = await admin.rpc("forget_files", { ws: input.workspaceId, keys, prefixes });
      if (forgotten.error) throw forgotten.error;
      return Response.json({ ok: true });
    }
    case "prune": {
      // After a recording was replaced: files of this video that no row names any more. Exports are left alone.
      const [clips, video] = await Promise.all([
        db.from("clips").select("id, original_key, proxy_key, strip_key").eq("video_id", input.videoId).eq("workspace_id", input.workspaceId),
        db.from("videos").select("thumb_key").eq("id", input.videoId).eq("workspace_id", input.workspaceId).maybeSingle(),
      ]);
      if (clips.error ?? video.error) throw clips.error ?? video.error;
      if (!video.data) throw new HttpError(404, "Deze video bestaat niet meer.");
      const used = new Set([video.data.thumb_key, ...clips.data!.flatMap((c) => [c.original_key, c.proxy_key, c.strip_key])]);
      // Someone else may be uploading a clip right now: its files are there before its row names them.
      const uploading = clips.data!.filter((c) => !c.original_key || !c.proxy_key || !c.strip_key).map((c) => `/${c.id}-`);
      const unused = (k: string) => /-(origineel\.\w+|proxy\.mp4|strip\.json|thumb\.jpg)$/.test(k) && !used.has(k) && !uploading.some((u) => k.includes(u));
      for await (const { files } of listFiles(`${prefix}v/${input.videoId}/`)) {
        const keys = files.map((f) => f.key).filter(unused);
        await deleteFiles(keys);
        const forgotten = await admin.rpc("forget_files", { ws: input.workspaceId, keys, prefixes: [] });
        if (forgotten.error) throw forgotten.error;
      }
      return Response.json({ ok: true });
    }
  }
});
