import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/** An error whose Dutch message may be shown to the user. Anything else becomes a general message, with the details in the log. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const route =
  (handler: (request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) return Response.json({ error: "Ongeldige invoer." }, { status: 400 });
      console.error(new URL(request.url).pathname, error);
      return Response.json({ error: "Er ging iets mis op de server. Probeer het opnieuw." }, { status: 500 });
    }
  };

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is niet ingesteld op de server.`); // for the log, not for the user
  return value;
}

export type Usage = {
  userId: string;
  plan: string;
  active: boolean;
  trialEndsAt: string;
  status: string | null;
  seats: number;
  seatsUsed: number;
  secondsLimit: number;
  secondsUsed: number;
  refinesLimit: number;
  refinesUsed: number;
  bytesLimit: number;
  bytesUsed: number;
};

export function tokenOf(request: Request): string {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Je bent niet ingelogd.");
  return token;
}

/** Supabase as the caller: row level security applies to everything a function does with it. */
export const asUser = (token: string): SupabaseClient =>
  createClient(env("VITE_SUPABASE_URL"), env("VITE_SUPABASE_PUBLISHABLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { authorization: `Bearer ${token}` } },
  });

/** Bypasses row level security. For what members may not write themselves (payments, metered use, stored files) and for removals, always after the caller was checked. */
export const asAdmin = (): SupabaseClient => createClient(env("VITE_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });

/** Lets a request through only for a member of the workspace. The database checks the token and the membership in one go. */
export async function requireMember(request: Request, workspaceId: string): Promise<{ db: SupabaseClient; usage: Usage }> {
  const db = asUser(tokenOf(request));
  const { data, error } = await db.rpc("workspace_usage", { ws: workspaceId });
  if (error?.code === "PGRST301" || error?.code === "PGRST303" || error?.code === "42501") throw new HttpError(401, "Je sessie is verlopen. Log opnieuw in.");
  if (error) throw error;
  if (!data) throw new HttpError(403, "Je hebt geen toegang tot deze werkruimte.");
  return { db, usage: data as Usage };
}

/** For what costs money or cannot be undone. */
export async function requireOwner(request: Request, workspaceId: string): Promise<{ db: SupabaseClient; usage: Usage; email: string }> {
  const { db, usage } = await requireMember(request, workspaceId);
  const [owned, email] = await Promise.all([db.rpc("my_owned_workspaces"), db.rpc("my_email")]);
  if (owned.error ?? email.error) throw owned.error ?? email.error;
  if (!(owned.data as string[]).includes(workspaceId)) throw new HttpError(403, "Alleen een eigenaar kan dit doen.");
  return { db, usage, email: email.data as string };
}

export function requireActive(usage: Usage): void {
  if (!usage.active) throw new HttpError(402, usage.plan === "trial" ? "Je proefperiode is afgelopen. Kies een abonnement bij Instellingen." : "Je abonnement is niet actief. Bekijk het bij Instellingen.");
}
