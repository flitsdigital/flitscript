import { z } from "zod";
import { elevenLabsProvider } from "../server/elevenlabs";
import { HttpError, requireActive, requireMember, route } from "../server/http";
import { sanitizeKeyterms } from "../server/transcription";

// Vercel caps request bodies at 4.5 MB; the client's 16 kbps Opus fits about 30 minutes in this.
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/** The least bits per second Opus speech can have; turns a file size into the longest it can last. */
const MIN_BITRATE = 6000;

export const POST = route(async (request) => {
  const form = await request.formData().catch(() => {
    throw new HttpError(400, "Ongeldige upload.");
  });
  const workspaceId = z.uuid().parse(form.get("workspaceId"));
  const seconds = z.coerce.number().positive().max(1900).parse(form.get("seconds"));
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) throw new HttpError(400, "Geen audio ontvangen.");
  if (audio.size > MAX_AUDIO_BYTES) throw new HttpError(413, "De audio is te groot (maximaal 30 minuten).");

  const { db, usage } = await requireMember(request, workspaceId);
  requireActive(usage);
  // `seconds` comes from the browser, so the file size sets the least it can be charged for.
  const charged = Math.max(seconds, (audio.size * 8) / 64_000, Math.min(seconds, (audio.size * 8) / MIN_BITRATE));
  if (usage.secondsUsed + charged > usage.secondsLimit) throw new HttpError(402, "De transcriptieminuten van deze maand zijn op. Kies een groter abonnement bij Instellingen.");

  const keyterms = sanitizeKeyterms(form.getAll("keyterms").filter((v): v is string => typeof v === "string"));
  let words;
  try {
    words = await elevenLabsProvider.transcribe(audio, { language: "nl", keyterms });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Details (provider status and body) stay in the server log; the browser gets a plain message.
    console.error("transcribe failed", error);
    throw new HttpError(502, "De spraakdienst gaf een fout. Probeer het opnieuw.");
  }
  const { error } = await db.rpc("record_usage", { ws: workspaceId, used_seconds: charged });
  if (error) console.error("record_usage failed", error);
  return Response.json({ words });
});
