import type { SceneInput } from "../engine/scene";
import type { Size } from "../engine/types";
import type { fontSource } from "../fonts/fonts";
import type { VideoMeta } from "../media/probe";
import { claimScratch } from "../media/scratch";

export type RenderClip = { id: string; url: string; size: number; meta: VideoMeta };
export type RenderRequest = {
  /** Name of the file in this browser's private storage. */
  file: string;
  scene: SceneInput;
  clips: RenderClip[];
  fonts: ReturnType<typeof fontSource>[];
  size: Size;
  codec: "avc" | "hevc";
  bitrate: number;
  fps: number;
  captions: boolean;
  /** Take the sound over as it is; only when nothing was cut. */
  copySound: boolean;
};
export type RenderMessage = { type: "progress"; progress: number } | { type: "done" } | { type: "error"; message: string };

/** Renders in a worker, so it goes on while you do something else. The file exists until `discard`. */
export async function render(request: RenderRequest, onProgress: (progress: number) => void, signal: AbortSignal): Promise<{ file: File; discard: () => void }> {
  const { read, discard } = claimScratch(request.file);
  const worker = new Worker(new URL("./render-worker.ts", import.meta.url), { type: "module" });
  try {
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Afgebroken", "AbortError")), { once: true });
      signal.throwIfAborted();
      worker.onmessage = ({ data }: MessageEvent<RenderMessage>) => {
        if (data.type === "progress") onProgress(data.progress);
        else if (data.type === "done") resolve();
        else reject(new Error(data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || "De export is vastgelopen."));
      worker.postMessage(request);
    });
    return { file: await read(), discard };
  } catch (error) {
    worker.terminate();
    discard();
    throw error;
  } finally {
    worker.terminate();
  }
}
