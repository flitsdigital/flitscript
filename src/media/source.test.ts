import { afterEach, expect, it, vi } from "vitest";
import { RemoteFile } from "./source";

const MB = 1024 * 1024;
afterEach(() => vi.unstubAllGlobals());
/** Storage where every byte is the number of its megabyte. */
function storage() {
  const asked: number[] = [];
  vi.stubGlobal("fetch", async (_: string, { headers }: { headers: { range: string } }) => {
    const [start, end] = /(\d+)-(\d+)/.exec(headers.range)!.slice(1).map(Number) as [number, number];
    asked.push(start / MB);
    return new Response(new Uint8Array(end - start + 1).fill((start / MB) % 251));
  });
  return asked;
}

it("reads across chunks and fetches each once", async () => {
  const asked = storage();
  const file = new RemoteFile(3 * MB + 10, async () => "https://opslag.test/video");
  const bytes = await file.read(MB - 2, MB + 2);
  expect([...bytes]).toEqual([0, 0, 1, 1]);
  await file.fill();
  await file.read(0, 3 * MB + 10);
  expect(asked.sort()).toEqual([0, 1, 2, 3]);
});

it("keeps only the last part of a long file, and reads ahead in it", async () => {
  const asked = storage();
  const file = new RemoteFile(600 * MB, async () => "https://opslag.test/video");
  await file.fill();
  expect(asked).toEqual([]);
  await file.read(0, 10);
  expect(asked).toEqual([0, 1, 2, 3, 4]);
  for (let i = 1; i < 400; i++) await file.read(i * MB, i * MB + 1);
  expect((file as unknown as { chunks: Map<number, unknown> }).chunks.size).toBe(256);
  asked.length = 0;
  expect([...(await file.read(5 * MB, 5 * MB + 1))]).toEqual([5]);
  expect(asked[0]).toBe(5);
});

it("asks again when an answer is cut short", async () => {
  let calls = 0;
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(calls++ ? 10 : 0).fill(7)));
  const file = new RemoteFile(10, async () => "https://opslag.test/video");
  expect([...(await file.read(0, 3))]).toEqual([7, 7, 7]);
  expect(calls).toBe(2);
});
