import { z } from "zod";
import { cancelSubscriptions, stripeClient } from "../server/billing.js";
import { asAdmin, asUser, HttpError, requireOwner, route, tokenOf } from "../server/http.js";
import { deletePrefix } from "../server/storage.js";

const body = z.discriminatedUnion("what", [z.object({ what: z.literal("workspace"), workspaceId: z.uuid() }), z.object({ what: z.literal("account") })]);

/** Removes a whole workspace, or the caller's own account. */
export const POST = route(async (request) => {
  const input = body.parse(await request.json().catch(() => null));
  const admin = asAdmin();

  if (input.what === "workspace") {
    await requireOwner(request, input.workspaceId);
    // Payment first: if that fails, everything is still there and the owner can try again.
    await cancelSubscriptions(stripeClient, admin, input.workspaceId);
    const { error } = await admin.from("workspaces").delete().eq("id", input.workspaceId);
    if (error) throw error;
    await deletePrefix(`${input.workspaceId}/`);
    return Response.json({ ok: true });
  }

  const token = tokenOf(request);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Je sessie is verlopen. Log opnieuw in.");
  const owned = await asUser(token).rpc("my_owned_workspaces");
  if (owned.error) throw owned.error;
  const others = await admin.from("members").select("workspace_id").in("workspace_id", owned.data as string[]).eq("role", "owner").neq("user_id", data.user.id);
  if (others.error) throw others.error;
  const shared = new Set(others.data.map((m) => m.workspace_id));
  if ((owned.data as string[]).some((ws) => !shared.has(ws))) throw new HttpError(409, "Je bent van een werkruimte de enige eigenaar. Maak eerst iemand anders eigenaar, of verwijder die werkruimte.");
  const removed = await admin.auth.admin.deleteUser(data.user.id);
  if (removed.error) throw removed.error;
  return Response.json({ ok: true });
});
