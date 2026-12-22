import { z } from "zod";
import { billingUrl, stripeClient } from "../server/billing.js";
import { asAdmin, requireOwner, route } from "../server/http.js";

const body = z.object({ workspaceId: z.uuid(), plan: z.enum(["solo", "team", "bureau"]).nullable() });

export const POST = route(async (request) => {
  const { workspaceId, plan } = body.parse(await request.json().catch(() => null));
  const { usage, email } = await requireOwner(request, workspaceId);
  return Response.json({ url: await billingUrl(stripeClient(), asAdmin(), { workspaceId, plan, seatsUsed: usage.seatsUsed, email, origin: new URL(request.url).origin }) });
});
