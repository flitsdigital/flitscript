import { z } from "zod";
import { HttpError, requireActive, requireMember, route } from "../server/http";
import { refine } from "../server/refine";

const inputSchema = z.object({
  workspaceId: z.uuid(),
  words: z.array(z.object({ id: z.string().max(80), text: z.string().max(100) })).min(1).max(8000),
  groups: z.array(z.object({ id: z.string().max(80), wordIds: z.array(z.string().max(80)).min(1).max(40) })).max(8000),
  glossary: z.array(z.string().max(100)).max(1000),
});

export const POST = route(async (request) => {
  const { workspaceId, ...input } = inputSchema.parse(await request.json().catch(() => null));
  const known = new Set(input.words.map((w) => w.id));
  if (input.groups.some((g) => g.wordIds.some((id) => !known.has(id)))) throw new HttpError(400, "Blok verwijst naar een onbekend woord.");

  const { db, usage } = await requireMember(request, workspaceId);
  requireActive(usage);
  if (usage.refinesUsed >= usage.refinesLimit) throw new HttpError(402, "De controlerondes van deze maand zijn op.");
  const { error } = await db.rpc("record_usage", { ws: workspaceId, used_seconds: 0, used_for: "refine" });
  if (error) throw error;
  return Response.json(await refine(input));
});
