import { ALL_FORMATS, CustomSource, Input, type VideoSample } from "mediabunny";
import type { Picture } from "../engine/render";

const CHUNK = 1024 * 1024;

export class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`Video laden mislukt (${status}).`);
  }
}

async function range(url: string, start: number, end: number, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, { headers: { range: `bytes=${start}-${end - 1}` }, signal });
  if (!response.ok) throw new HttpStatusError(response.status);
  return response;
}

/**
 * A stored file, read in ranges and kept in memory: every megabyte is fetched once, so scrubbing back is instant.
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
      chunk.catch(() => this.chunks.delete(index)); // next read tries again
      this.chunks.set(index, chunk);
    }
    return chunk;
  }
  private async load(index: number): Promise<Uint8Array<ArrayBuffer>> {
    const start = index * CHUNK;
    const end = Math.min(this.size, start + CHUNK);
    for (let attempt = 0; ; attempt++) {
      try {
        // A second try gets a new link: the old one may have expired.
        const response = await range(await this.url(attempt > 0), start, end, this.abort.signal);
        return new Uint8Array(await response.arrayBuffer());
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
    return out;
  }

  /** Fetches the rest in the background, two at a time. */
  async fill(): Promise<void> {
    let next = 0;
    const count = Math.ceil(this.size / CHUNK);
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
            return new Uint8Array(await (await range(url, start, end)).arrayBuffer());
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
