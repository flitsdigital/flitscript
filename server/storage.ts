import { AwsClient } from "aws4fetch";
import { env } from "./http";

// Cloudflare R2 through its S3 protocol. Files never pass through our functions: they only hand out signed links.

const DAY = 24 * 60 * 60;

function bucket() {
  const client = new AwsClient({ accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY"), service: "s3", region: process.env.R2_REGION ?? "auto" });
  const base = `${env("R2_ENDPOINT").replace(/\/$/, "")}/${env("R2_BUCKET")}`;
  const url = (key: string, query: Record<string, string> = {}) => {
    const u = new URL(`${base}/${key.split("/").map(encodeURIComponent).join("/")}`);
    for (const [name, value] of Object.entries(query)) u.searchParams.set(name, value);
    return u;
  };
  return { client, base, url };
}

async function presign(method: "GET" | "PUT", target: URL, seconds: number, datetime?: string): Promise<string> {
  target.searchParams.set("X-Amz-Expires", String(seconds));
  const signed = await bucket().client.sign(target.href, { method, aws: { signQuery: true, ...(datetime && { datetime }) } });
  return signed.url;
}

const decode = (xml: string) => xml.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => decode(m[1]!));

async function call(url: URL, init: RequestInit): Promise<string> {
  const response = await bucket().client.fetch(url.href, init);
  const text = await response.text();
  // S3 can answer 200 with an error in the body when completing an upload.
  if (!response.ok || /^\s*(<\?xml[^>]*>)?\s*<Error>/.test(text)) throw new StorageError(response.status, `Opslag ${response.status}: ${text.slice(0, 400)}`);
  return text;
}

export class StorageError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function createUpload(key: string, contentType: string): Promise<string> {
  const xml = await call(bucket().url(key, { uploads: "" }), { method: "POST", headers: { "content-type": contentType } });
  const id = tags(xml, "UploadId")[0];
  if (!id) throw new Error("Opslag gaf geen upload-id.");
  return id;
}

export const partUrl = (key: string, uploadId: string, part: number) => presign("PUT", bucket().url(key, { partNumber: String(part), uploadId }), DAY);
export const putUrl = (key: string) => presign("PUT", bucket().url(key), 3600);

/** Parts that already arrived, to resume an upload. */
export async function listParts(key: string, uploadId: string): Promise<{ part: number; etag: string; size: number }[]> {
  const parts: { part: number; etag: string; size: number }[] = [];
  let marker = "0";
  for (;;) {
    const xml = await call(bucket().url(key, { uploadId, "part-number-marker": marker }), { method: "GET" });
    for (const p of xml.match(/<Part>[\s\S]*?<\/Part>/g) ?? []) parts.push({ part: Number(tags(p, "PartNumber")[0]), etag: tags(p, "ETag")[0]!, size: Number(tags(p, "Size")[0]) });
    const next = tags(xml, "NextPartNumberMarker")[0];
    if (tags(xml, "IsTruncated")[0] !== "true" || !next || next === marker) return parts;
    marker = next;
  }
}

export async function completeUpload(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void> {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const body = `<CompleteMultipartUpload>${[...parts]
    .sort((a, b) => a.part - b.part)
    .map((p) => `<Part><PartNumber>${p.part}</PartNumber><ETag>${escape(p.etag)}</ETag></Part>`)
    .join("")}</CompleteMultipartUpload>`;
  await call(bucket().url(key, { uploadId }), { method: "POST", body, headers: { "content-type": "application/xml" } });
}

export const abortUpload = (key: string, uploadId: string) => call(bucket().url(key, { uploadId }), { method: "DELETE" });

/**
 * A link to read a file. Signed per six-hour block, so the same file keeps the same link for a while and the browser
 * can cache it. `download` makes the browser save it under that name.
 */
export function readUrl(key: string, download?: string): Promise<string> {
  const block = new Date(Math.floor(Date.now() / 21_600_000) * 21_600_000).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const query = download ? { "response-content-disposition": `attachment; filename="${download.replace(/[^\w.-]/g, "_")}"` } : undefined;
  return presign("GET", bucket().url(key, query), DAY, block);
}

/** Deletes everything under a prefix, or only the files `match` says yes to. */
export async function deletePrefix(prefix: string, match: (key: string) => boolean = () => true): Promise<void> {
  const { base, client } = bucket();
  for (;;) {
    const list = new URL(base);
    list.searchParams.set("list-type", "2");
    list.searchParams.set("prefix", prefix);
    const keys = (await call(list, { method: "GET" })).match(/<Contents>[\s\S]*?<\/Contents>/g)?.map((c) => tags(c, "Key")[0]!).filter(match) ?? [];
    if (!keys.length) return;
    for (let i = 0; i < keys.length; i += 20) {
      const results = await Promise.all(keys.slice(i, i + 20).map((key) => client.fetch(bucket().url(key).href, { method: "DELETE" })));
      const failed = results.find((r) => !r.ok && r.status !== 404);
      if (failed) throw new StorageError(failed.status, `Verwijderen mislukt: ${failed.status}`);
    }
  }
}
