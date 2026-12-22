import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteFiles, listFiles } from "./storage.js";

const DAY = 24 * 3600 * 1000;

/**
 * Compares the bucket with the administration. Files of videos, media and workspaces that are gone get deleted, for
 * example of an upload that finished just after its video was removed. The database decides; see `reconcile_files`.
 */
export async function sweep(admin: SupabaseClient, now = Date.now()): Promise<{ seen: number; deleted: number }> {
  let after = "";
  let seen = 0;
  let deleted = 0;
  for await (const { files, last } of listFiles("")) {
    const upto = last ? null : files.at(-1)!.key;
    const { data, error } = await admin.rpc("reconcile_files", { files: files.map(({ key, size, modified }) => ({ key, size, old: modified < now - DAY })), after, upto });
    if (error) throw error;
    await deleteFiles(data as string[]);
    seen += files.length;
    deleted += (data as string[]).length;
    if (upto) after = upto;
  }
  return { seen, deleted };
}
