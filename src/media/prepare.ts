import { AppError } from "../data/db";
import type { VideoMeta } from "./probe";
import { claimScratch } from "./scratch";

/** What the timeline draws: evenly spaced frames and the loudness (0..100) of the sound. */
export type Strip = { frames: string[]; frameWidth: number; peaksPerSecond: number; peaks: number[] };
/** Sound for speech recognition; `offset` is where it starts in the clip. */
export type Speech = { audio: Blob | null; offset: number };
export type Prepared = { thumb: Blob; strip: Strip };

/** `proxy` is where the light copy goes, see `scratch.ts`. Without `meta` only the speech is taken out, for a file that already starts at 0 (our own light copy). */
export type PrepareRequest = { file: Blob; meta: VideoMeta | null; proxy: string };
export type PrepareMessage = ({ type: "audio" } & Speech) | { type: "progress"; progress: number } | ({ type: "done" } & Prepared) | { type: "error"; message: string };

function run<T>(request: PrepareRequest, signal: AbortSignal, onMessage: (message: PrepareMessage, resolve: (value: T) => void) => void): Promise<T> {
  // In a worker the app stays smooth and a background tab isn't throttled.
  const worker = new Worker(new URL("./prepare-worker.ts", import.meta.url), { type: "module" });
  return new Promise<T>((resolve, reject) => {
    const fail = (cause: unknown) => reject(new AppError("De video kon niet worden omgezet. Probeer het opnieuw, of zet hem eerst om naar MP4.", { cause }));
    signal.addEventListener("abort", () => reject(new DOMException("Afgebroken", "AbortError")), { once: true });
    signal.throwIfAborted();
    worker.onmessage = ({ data }: MessageEvent<PrepareMessage>) => (data.type === "error" ? fail(data.message) : onMessage(data, resolve));
    worker.onerror = (e) => fail(e.message);
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

/** The light copy exists until `discard`. */
export async function prepare(file: File, meta: VideoMeta, { onSpeech, onProgress, signal }: { onSpeech: (speech: Speech) => void; onProgress: (progress: number) => void; signal: AbortSignal }): Promise<Prepared & { proxy: File; discard: () => void }> {
  const name = `${crypto.randomUUID()}-proxy.mp4`;
  const { read, discard } = claimScratch(name);
  try {
    const { thumb, strip } = await run<Prepared>({ file, meta, proxy: name }, signal, (message, resolve) => {
      if (message.type === "audio") onSpeech(message);
      else if (message.type === "progress") onProgress(message.progress);
      else if (message.type === "done") resolve(message);
    });
    return { thumb, strip, proxy: await read(), discard };
  } catch (error) {
    discard();
    throw error;
  }
}

export const extractSpeech = (file: Blob, signal: AbortSignal) =>
  run<Speech>({ file, meta: null, proxy: "" }, signal, (message, resolve) => {
    if (message.type === "audio") resolve(message);
  });
