import { QueryClient } from "@tanstack/react-query";
import { createClient } from "@supabase/supabase-js";
import type { Database, Tables } from "./schema";

// The publishable key is meant for the browser; row level security decides what a session may read or write.
export const supabase = createClient<Database>(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);

export type Client = Tables<"clients">;
export type Video = Tables<"videos">;
export type ClipRow = Tables<"clips">;
export type VersionRow = Tables<"versions">;
export type StyleRow = Tables<"caption_styles">;
export type MediaItem = Tables<"media_items">;
export type ExportRow = Tables<"exports">;
export type Plan = Tables<"plans">;

/** An error with a message meant for the user. */
export class AppError extends Error {}

export function toMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  const e = error as { message?: string; code?: string; status?: number } | null;
  // P0001 is a `raise exception` in our own SQL, already written for people.
  if (e?.code === "P0001") return e.message ?? "Er ging iets mis.";
  if (e?.code === "23505") return "Dat bestaat al.";
  if (e?.code === "23514") return "Die waarde is niet toegestaan.";
  if (/fetch|network|load failed/i.test(e?.message ?? "")) return "Geen verbinding. Controleer je internet en probeer het opnieuw.";
  if (e?.code === "PGRST301" || e?.code === "PGRST303") return "Je sessie is verlopen. Log opnieuw in.";
  console.error(error);
  return "Er ging iets mis. Probeer het opnieuw.";
}

/** Unwraps a Supabase result: the data, or an error with a readable message. */
export async function must<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new AppError(toMessage(error), { cause: error });
  return data as NonNullable<T>;
}

/** Calls one of our own functions in /api. */
export async function api<T>(name: string, body: FormData | object, signal?: AbortSignal): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new AppError("Je sessie is verlopen. Log opnieuw in.");
  const json = !(body instanceof FormData);
  let response: Response;
  try {
    response = await fetch(`/api/${name}`, {
      method: "POST",
      headers: { authorization: `Bearer ${data.session.access_token}`, ...(json && { "content-type": "application/json" }) },
      body: json ? JSON.stringify(body) : body,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AppError(toMessage(error), { cause: error });
  }
  const result = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, result.error ?? `De server gaf een fout (${response.status}).`);
  return result;
}
export class ApiError extends AppError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1 } },
});
