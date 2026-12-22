import { useQuery } from "@tanstack/react-query";
import { api, AppError, queryClient } from "./db";

const SIX_HOURS = 6 * 3600 * 1000;
type Wanted = { key: string; download?: string; resolve: (url: string) => void; reject: (error: unknown) => void };
let wanted: Wanted[] = [];

/** A signed link to a stored file. Requests made in the same moment go out as one. */
function requestUrl(key: string, download?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!wanted.length) setTimeout(flush, 10);
    wanted.push({ key, download, resolve, reject });
  });
}
function flush() {
  const batch = wanted;
  wanted = [];
  const byWorkspace = Map.groupBy(batch, (w) => w.key.split("/")[0]!);
  for (const [workspaceId, all] of byWorkspace) {
    for (let i = 0; i < all.length; i += 200) {
      const part = all.slice(i, i + 200);
      api<{ urls: string[] }>("storage", { workspaceId, action: "read", files: part.map(({ key, download }) => ({ key, download })) }).then(
        ({ urls }) => part.forEach((w, n) => w.resolve(urls[n]!)),
        (error: unknown) => part.forEach((w) => w.reject(error)),
      );
    }
  }
}

const options = (key: string) => ({ queryKey: ["file", key], queryFn: () => requestUrl(key), staleTime: SIX_HOURS, gcTime: SIX_HOURS });
export const fileUrl = (key: string) => queryClient.fetchQuery(options(key));
/** After a 403: the link expired, get a new one. */
export const freshFileUrl = (key: string) => queryClient.fetchQuery({ ...options(key), staleTime: 0 });
export const useFileUrl = (key: string | null | undefined) => useQuery({ ...options(key ?? ""), enabled: !!key }).data;

export async function readFile(key: string): Promise<Blob> {
  let response = await fetch(await fileUrl(key));
  if (response.status === 403) response = await fetch(await freshFileUrl(key));
  if (!response.ok) throw new AppError(`Een bestand kon niet worden geladen (${response.status}).`);
  return response.blob();
}

export async function downloadFile(key: string, name: string): Promise<void> {
  saveAs(await requestUrl(key, name), name);
}
export function saveAs(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

const workspaceOf = (key: string) => key.split("/")[0]!;

/** Stores a small file in one go. */
export async function putFile(key: string, blob: Blob, signal?: AbortSignal): Promise<void> {
  const { url } = await api<{ url: string }>("storage", { workspaceId: workspaceOf(key), action: "put", key, size: blob.size }, signal);
  await send(url, blob, undefined, signal);
  queryClient.removeQueries({ queryKey: ["file", key] });
}

/** PUT with upload progress, which `fetch` can't report. */
function send(url: string, blob: Blob, onProgress?: (loaded: number) => void, signal?: AbortSignal): Promise<XMLHttpRequest> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal?.addEventListener("abort", abort, { once: true });
    xhr.open("PUT", url);
    if (blob.type) xhr.setRequestHeader("content-type", blob.type);
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded);
    xhr.onload = () => (xhr.status < 300 ? resolve(xhr) : reject(new AppError(`Uploaden mislukt (${xhr.status}).`)));
    xhr.onerror = () => reject(new AppError("Uploaden mislukt: geen verbinding."));
    xhr.onabort = () => reject(new DOMException("Afgebroken", "AbortError"));
    xhr.onloadend = () => signal?.removeEventListener("abort", abort);
    if (signal?.aborted) reject(new DOMException("Afgebroken", "AbortError"));
    else xhr.send(blob);
  });
}

const PART = 16 * 1024 * 1024;
const PARALLEL = 4;
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), reject(new DOMException("Afgebroken", "AbortError"))), { once: true });
  });

type Multipart = {
  key: string;
  file: Blob;
  /** From an earlier attempt: parts that arrived are skipped. */
  uploadId?: string;
  onUploadId: (id: string) => void;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
};
/** Uploads a big file in parts: resumable, and a hiccup only repeats one part. */
export async function uploadLarge({ key, file, uploadId, onUploadId, onProgress, signal }: Multipart): Promise<void> {
  const workspaceId = workspaceOf(key);
  const call = <T,>(body: object) => api<T>("storage", { workspaceId, key, ...body }, signal);
  // S3 allows 10,000 parts.
  const partSize = Math.max(PART, Math.ceil(file.size / 9000 / PART) * PART);
  const count = Math.max(1, Math.ceil(file.size / partSize));
  const sizeOf = (part: number) => Math.min(partSize, file.size - (part - 1) * partSize);

  const done = new Map<number, string>();
  if (uploadId) {
    const { parts } = await call<{ parts: { part: number; etag: string; size: number }[] | null }>({ action: "uploaded", uploadId });
    if (parts) for (const p of parts) if (p.part <= count && p.size === sizeOf(p.part)) done.set(p.part, p.etag);
    if (!parts) uploadId = undefined;
  }
  if (!uploadId) {
    uploadId = (await call<{ uploadId: string }>({ action: "create", size: file.size, contentType: file.type || "video/mp4" })).uploadId;
    onUploadId(uploadId);
  }

  const loaded = new Map<number, number>([...done.keys()].map((p) => [p, sizeOf(p)]));
  const report = () => onProgress([...loaded.values()].reduce((a, b) => a + b, 0) / file.size);
  report();
  const todo = Array.from({ length: count }, (_, i) => i + 1).filter((p) => !done.has(p));

  async function worker() {
    for (let part = todo.shift(); part; part = todo.shift()) {
      const start = (part - 1) * partSize;
      const blob = file.slice(start, start + partSize);
      for (let attempt = 0; ; attempt++) {
        try {
          const { urls } = await call<{ urls: string[] }>({ action: "parts", uploadId, parts: [part] });
          const xhr = await send(urls[0]!, blob, (n) => (loaded.set(part!, n), report()), signal);
          const etag = xhr.getResponseHeader("etag");
          if (!etag) throw new AppError("De opslag geeft geen ETag terug. Controleer de CORS-instellingen van de bucket.");
          done.set(part, etag);
          break;
        } catch (error) {
          loaded.delete(part);
          if (signal.aborted || attempt >= 5) throw error;
          await wait(Math.min(30_000, 1000 * 2 ** attempt), signal);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker));
  await call({ action: "complete", uploadId, parts: [...done].map(([part, etag]) => ({ part, etag })) });
  onProgress(1);
}
