import { z } from "zod";
import { elevenLabsProvider } from "../server/elevenlabs.js";
import { asAdmin, HttpError, requireActive, requireMember, route } from "../server/http.js";
import { sanitizeKeyterms } from "../server/transcription.js";

// Vercel caps request bodies at 4.5 MB; the browser picks a bitrate that fits 30 minutes in this (src/media/prepare-worker.ts).
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

export const POST = route(async (request) => {
  const form = await request.formData().catch(() => {
    throw new HttpError(400, "Ongeldige upload.");
  });
  const workspaceId = z.uuid().parse(form.get("workspaceId"));
  const seconds = z.coerce.number().positive().max(1900).parse(form.get("seconds"));
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) throw new HttpError(400, "Geen audio ontvangen.");
  if (audio.size > MAX_AUDIO_BYTES) throw new HttpError(413, "De audio is te groot (maximaal 30 minuten).");

  const { usage } = await requireMember(request, workspaceId);
  requireActive(usage);
  const admin = asAdmin();
  const { data: charge, error } = await admin.rpc("charge_usage", { ws: workspaceId, who: usage.userId, used_for: "transcription", used_seconds: seconds });
  if (error) throw error;
  if (charge === null) throw new HttpError(402, "De transcriptieminuten van deze maand zijn op. Kies een groter abonnement bij Instellingen.");

  const keyterms = sanitizeKeyterms(form.getAll("keyterms").filter((v): v is string => typeof v === "string"));
  let words;
  try {
    words = await elevenLabsProvider.transcribe(audio, { language: "nl", keyterms });
  } catch (error) {
    const refund = await admin.from("usage_events").delete().eq("id", charge);
    if (refund.error) console.error("refund failed", refund.error);
    if (error instanceof HttpError) throw error;
    // Details (provider status and body) stay in the server log; the browser gets a plain message.
    console.error("transcribe failed", error);
    throw new HttpError(502, "De spraakdienst gaf een fout. Probeer het opnieuw.");
  }
  // `seconds` came from the browser. The last word shows how long the recording really was.
  const spoken = words.at(-1)?.end ?? 0;
  if (spoken > seconds) {
    const correction = await admin.from("usage_events").update({ seconds: spoken }).eq("id", charge);
    if (correction.error) console.error("correction failed", correction.error);
  }
  return Response.json({ words });
});
