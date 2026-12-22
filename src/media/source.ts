import { ALL_FORMATS, CustomSource, Input, type VideoSample } from "mediabunny";
import type { Picture } from "../engine/render";

const CHUNK = 1024 * 1024;
/** Chunks kept per file, so about 13 minutes of light copy. */
const KEEP = 256;
/** Chunks fetched ahead of where a longer file is being read, about 12 seconds. */
const AHEAD = 4;

export class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`Video laden mislukt (${status}).`);
  }
}

async function range(url: string, start: number, end: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, { headers: { range: `bytes=${start}-${end - 1}` }, signal });
  if (!response.ok) throw new HttpStatusError(response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Cut short, or the whole file instead of the part: never pass that on as video.
  if (bytes.length !== end - start) throw new Error(`Video laden mislukt (${bytes.length} van ${end - start} bytes).`);
  return bytes;
}

/**
 * A stored file, read in ranges and kept in memory, so scrubbing back is instant. Of a long one only the part that was
 * used last stays.
 * The size comes from our own database, because not every storage tells it to a browser.
 */
export class RemoteFile {
  private chunks = new Map<number, Promise<Uint8Array<ArrayBuffer>>>();
  private abort = new AbortController();
  constructor(
    readonly size: number,
    private readonly url: (fresh: boolean) => Promise<string>,
  ) {}

  private chunk(index: number): Promise<Uint8Array<ArrayBuffer>> {
    let chunk = this.chunks.get(index);
    if (!chunk) {
      chunk = this.load(index);
      const loading = chunk;
      loading.catch(() => this.chunks.get(index) === loading && this.chunks.delete(index)); // next read tries again
    }
    // Used last goes to the back; the front is what can be missed.
    this.chunks.delete(index);
    this.chunks.set(index, chunk);
    if (this.chunks.size > KEEP) this.chunks.delete(this.chunks.keys().next().value!);
    return chunk;
  }
  private async load(index: number): Promise<Uint8Array<ArrayBuffer>> {
    const start = index * CHUNK;
    const end = Math.min(this.size, start + CHUNK);
    for (let attempt = 0; ; attempt++) {
      try {
        // A second try gets a new link: the old one may have expired.
        return await range(await this.url(attempt > 0), start, end, this.abort.signal);
      } catch (error) {
        if (this.abort.signal.aborted || attempt >= 3) throw error;
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
      }
    }
  }

  async read(start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
    const out = new Uint8Array(end - start);
    const first = Math.floor(start / CHUNK);
    const last = Math.floor((end - 1) / CHUNK);
    await Promise.all(
      Array.from({ length: last - first + 1 }, async (_, i) => {
        const index = first + i;
        const data = await this.chunk(index);
        const at = index * CHUNK;
        out.set(data.subarray(Math.max(0, start - at), Math.min(data.length, end - at)), Math.max(0, at - start));
      }),
    );
    if (this.count > KEEP) for (let i = last + 1; i <= last + AHEAD && i < this.count; i++) if (!this.chunks.has(i)) void this.chunk(i).catch(() => {});
    return out;
  }

  private get count() {
    return Math.ceil(this.size / CHUNK);
  }
  /** Fetches the rest in the background, two at a time. A long file is fetched as it is used. */
  async fill(): Promise<void> {
    if (this.count > KEEP) return;
    let next = 0;
    const { count } = this;
    const worker = async () => {
      while (next < count && !this.abort.signal.aborted) await this.chunk(next++).catch(() => {});
    };
    await Promise.all([worker(), worker()]);
  }

  input(): Input {
    return new Input({ formats: ALL_FORMATS, source: new CustomSource({ getSize: () => this.size, read: (start, end) => this.read(start, end), prefetchProfile: "none" }) });
  }
  close() {
    this.abort.abort();
    this.chunks.clear();
  }
}

/** Reads a big stored file front to back without keeping it, for exports. */
export function streamInput(url: string, size: number): Input {
  return new Input({
    formats: ALL_FORMATS,
    source: new CustomSource({
      getSize: () => size,
      prefetchProfile: "network",
      maxCacheSize: 64 * 1024 * 1024,
      read: async (start, end) => {
        for (let attempt = 0; ; attempt++) {
          try {
            return await range(url, start, end);
          } catch (error) {
            if (attempt >= 4) throw error;
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
          }
        }
      },
    }),
  });
}

/**
 * A decoded frame as `renderFrame` wants it. Chrome turns HDR into SDR by itself, but too dark: white lands on 187 and
 * mid grey on 92 instead of 128. Laying the picture over itself with "screen" at 60% puts mid grey back on 127 and
 * lets highlights roll off to 255. Measured for HLG and PQ, see DECISIONS.md. Everything that shows a source frame
 * (proxy, thumbnail, export) goes through here, so they match.
 */
export function pictureOf(sample: VideoSample, hdr: boolean): Picture {
  return {
    width: sample.displayWidth,
    height: sample.displayHeight,
    draw(ctx, x, y, width, height) {
      sample.draw(ctx, x, y, width, height);
      if (!hdr) return;
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha *= 0.6;
      sample.draw(ctx, x, y, width, height);
      ctx.restore();
    },
  };
}
