import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ api, AppError: Error, queryClient: {} }));
import { uploadLarge } from "./files";

const MB = 1024 * 1024;
let sent: number[] = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      upload = {};
      status = 200;
      url = "";
      onload = () => {};
      onloadend = () => {};
      open(_: string, url: string) {
        this.url = url;
      }
      setRequestHeader() {}
      getResponseHeader = () => `nieuw-${this.url}`;
      send() {
        sent.push(Number(this.url));
        queueMicrotask(() => (this.onload(), this.onloadend()));
      }
    },
  );
});
/** 40 MB is three parts: 16, 16 and 8. */
async function resume(parts: { part: number; etag: string; size: number | null }[] | null) {
  api.mockReset().mockImplementation((_: string, body: { action: string; parts?: number[] }) =>
    Promise.resolve({ uploaded: { parts }, create: { uploadId: "nieuw" }, parts: { urls: body.parts?.map(String) }, complete: {} }[body.action]),
  );
  const onUploadId = vi.fn();
  await uploadLarge({ key: "w/v/x.mov", file: new Blob([new Uint8Array(40 * MB)]), uploadId: "oud", onUploadId, onProgress: () => {}, signal: new AbortController().signal });
  return { complete: api.mock.calls.at(-1)![1], onUploadId };
}

it("stuurt bij hervatten alleen wat ontbreekt en levert alle stukken in", async () => {
  const { complete, onUploadId } = await resume([
    { part: 1, etag: "oud-1", size: 16 * MB },
    { part: 3, etag: "oud-3", size: 8 * MB },
  ]);
  expect(sent).toEqual([2]);
  expect(onUploadId).not.toHaveBeenCalled();
  expect(complete.uploadId).toBe("oud");
  expect(new Map(complete.parts.map((p: { part: number; etag: string }) => [p.part, p.etag]))).toEqual(new Map([[1, "oud-1"], [2, "nieuw-2"], [3, "oud-3"]]));
});

it("stuurt een stuk opnieuw als de grootte niet klopt of ontbreekt", async () => {
  await resume([
    { part: 1, etag: "oud-1", size: 5 * MB },
    { part: 2, etag: "oud-2", size: null },
    { part: 3, etag: "oud-3", size: 8 * MB },
  ]);
  expect(sent.sort()).toEqual([1, 2]);
});

it("begint opnieuw als de opslag de upload niet meer kent", async () => {
  const { complete, onUploadId } = await resume(null);
  expect(sent.sort()).toEqual([1, 2, 3]);
  expect(onUploadId).toHaveBeenCalledWith("nieuw");
  expect(complete.uploadId).toBe("nieuw");
});
