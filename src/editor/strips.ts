import { useQueries } from "@tanstack/react-query";
import { queryClient, type ClipRow } from "../data/db";
import { readFile } from "../data/files";
import type { Strip } from "../media/prepare";

const options = (clip: Pick<ClipRow, "strip_key">) => ({
  queryKey: ["strip", clip.strip_key],
  queryFn: async () => JSON.parse(await (await readFile(clip.strip_key!)).text()) as Strip,
  enabled: !!clip.strip_key,
  staleTime: Infinity,
});
export const loadStrip = (clip: Pick<ClipRow, "strip_key">) => queryClient.fetchQuery(options(clip));
/** Frames and loudness per recording, for the timeline. */
export function useStrips(clips: readonly ClipRow[]): Map<string, Strip> {
  return useQueries({
    queries: clips.map(options),
    combine: (results) => new Map(results.flatMap((r, i) => (r.data ? [[clips[i]!.id, r.data] as const] : []))),
  });
}
