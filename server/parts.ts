// Shared by the browser, which cuts the file, and the server, which signs a link for exactly that many bytes.
const PART = 16 * 1024 * 1024;

/** S3 allows 10,000 parts. */
const partSize = (fileSize: number) => Math.max(PART, Math.ceil(fileSize / 9000 / PART) * PART);
export const partCount = (fileSize: number) => Math.max(1, Math.ceil(fileSize / partSize(fileSize)));
/** Where part `n` (from 1) starts and how long it is. */
export function partRange(fileSize: number, n: number): { start: number; length: number } {
  const start = (n - 1) * partSize(fileSize);
  return { start, length: Math.min(partSize(fileSize), fileSize - start) };
}
