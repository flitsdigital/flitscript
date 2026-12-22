import { AwsClient } from "aws4fetch";
import { env } from "./http.js";

// Cloudflare R2 through its S3 protocol. Files never pass through our functions: they only hand out signed links.

const HOUR = 60 * 60;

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

async function presign(method: "GET" | "PUT", target: URL, seconds: number, { datetime, length }: { datetime?: string; length?: number } = {}): Promise<string> {
  target.searchParams.set("X-Amz-Expires", String(seconds));
  // aws4fetch leaves content-length out of the signature unless told to sign all headers.
  const signed = await bucket().client.sign(target.href, {
    method,
    ...(length !== undefined && { headers: { "content-length": String(length) } }),
    aws: { signQuery: true, allHeaders: true, ...(datetime && { datetime }) },
  });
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

/** Upload links work once for exactly `length` bytes and must be used soon; an upload that has started may take as long as it needs. */
export const partUrl = (key: string, uploadId: string, part: number, length: number) => presign("PUT", bucket().url(key, { partNumber: String(part), uploadId }), HOUR / 4, { length });
export const putUrl = (key: string, length: number) => presign("PUT", bucket().url(key), HOUR / 4, { length });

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

/**
 * A link to read a file. Signed per six-hour block, so the same file keeps the same link for a while and the browser
 * can cache it: it lives for 6 to 12 hours, and no longer, because it also works for someone who just left. `download` makes the browser save it under that name.
 */
export function readUrl(key: string, download?: string): Promise<string> {
  const block = new Date(Math.floor(Date.now() / 21_600_000) * 21_600_000).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const query = download ? { "response-content-disposition": `attachment; filename="${download.replace(/[^\w.-]/g, "_")}"` } : undefined;
  // Ten minutes extra, so a link the browser keeps for six hours never runs out first.
  return presign("GET", bucket().url(key, query), 12 * HOUR + 600, { datetime: block });
}

export type StoredFile = { key: string; size: number; modified: number };

/** Everything in the bucket under a prefix, in pages of at most 1000 and in order of name. */
export async function* listFiles(prefix: string): AsyncGenerator<{ files: StoredFile[]; last: boolean }> {
  let token: string | undefined;
  do {
    const list = new URL(bucket().base);
    list.searchParams.set("list-type", "2");
    list.searchParams.set("prefix", prefix);
    if (token) list.searchParams.set("continuation-token", token);
    const xml = await call(list, { method: "GET" });
    token = tags(xml, "IsTruncated")[0] === "true" ? tags(xml, "NextContinuationToken")[0] : undefined;
    const files = (xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? []).map((c) => ({ key: tags(c, "Key")[0]!, size: Number(tags(c, "Size")[0]), modified: Date.parse(tags(c, "LastModified")[0]!) }));
    yield { files, last: !token };
  } while (token);
}

export async function deleteFiles(keys: string[]): Promise<void> {
  const { client, url } = bucket();
  for (let i = 0; i < keys.length; i += 20) {
    const results = await Promise.all(keys.slice(i, i + 20).map((key) => client.fetch(url(key).href, { method: "DELETE" })));
    const failed = results.find((r) => !r.ok && r.status !== 404);
    if (failed) throw new StorageError(failed.status, `Verwijderen mislukt: ${failed.status}`);
  }
}

export async function deletePrefix(prefix: string): Promise<void> {
  for await (const { files } of listFiles(prefix)) await deleteFiles(files.map((f) => f.key));
}
