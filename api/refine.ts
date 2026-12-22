import { z } from "zod";
import { asAdmin, HttpError, requireActive, requireMember, route } from "../server/http.js";
import { refine } from "../server/refine.js";

const inputSchema = z
  .object({
    workspaceId: z.uuid(),
    words: z.array(z.object({ id: z.string().max(80), text: z.string().max(100) })).min(1).max(8000),
    glossary: z.array(z.string().max(100)).max(1000),
  })
  // Half an hour of fast speech is about 40,000 characters. More is not a transcript.
  .refine(({ words, glossary }) => words.reduce((n, w) => n + w.text.length, 0) <= 80_000 && glossary.reduce((n, t) => n + t.length, 0) <= 20_000);

export const POST = route(async (request) => {
  const { workspaceId, ...input } = inputSchema.parse(await request.json().catch(() => null));

  const { usage } = await requireMember(request, workspaceId);
  requireActive(usage);
  const { data: charge, error } = await asAdmin().rpc("charge_usage", { ws: workspaceId, who: usage.userId, used_for: "refine", used_seconds: 0 });
  if (error) throw error;
  if (charge === null) throw new HttpError(402, "De controlerondes van deze maand zijn op.");
  return Response.json(await refine(input));
});
