import type { SceneInput } from "../engine/scene";
import type { Size } from "../engine/types";
import type { fontSource } from "../fonts/fonts";
import type { VideoMeta } from "../media/probe";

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

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true });
const lockName = (file: string) => `export:${file}`;

async function removeFile(file: string) {
  // A stopped worker lets go of its file a moment later.
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      return await (await folder()).removeEntry(file);
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** Renders in a worker, so it goes on while you do something else. The file exists until `discard`. */
export async function render(request: RenderRequest, onProgress: (progress: number) => void, signal: AbortSignal): Promise<{ file: File; discard: () => void }> {
  let release = () => {};
  // Held as long as this tab needs the file, so another tab doesn't tidy it away.
  void navigator.locks.request(lockName(request.file), () => new Promise<void>((resolve) => (release = resolve)));
  const discard = () => void removeFile(request.file).finally(() => release());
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
    return { file: await (await (await folder()).getFileHandle(request.file)).getFile(), discard };
  } catch (error) {
    worker.terminate();
    discard();
    throw error;
  } finally {
    worker.terminate();
  }
}

/** Files left behind by a tab that was closed. */
export async function tidyExports() {
  const directory = await folder();
  for await (const name of directory.keys()) await navigator.locks.request(lockName(name), { ifAvailable: true }, (lock) => (lock ? removeFile(name) : undefined));
}
