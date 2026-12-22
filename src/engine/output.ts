import type { Block } from "./blocks";
import type { Format, Size } from "./types";

function stamp(seconds: number, separator: "," | "."): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
}
const text = (b: Block) => b.words.map((w) => (w.emoji ? `${w.text} ${w.emoji}` : w.text)).join(" ");

/** Subtitles from the same blocks the video shows. */
export const toSrt = (blocks: readonly Block[]) => blocks.map((b, i) => `${i + 1}\n${stamp(b.start, ",")} --> ${stamp(b.end, ",")}\n${text(b)}\n`).join("\n");
export const toVtt = (blocks: readonly Block[]) => `WEBVTT\n\n${blocks.map((b) => `${stamp(b.start, ".")} --> ${stamp(b.end, ".")}\n${text(b)}\n`).join("\n")}`;

export const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "video";

export const RESOLUTIONS = [720, 1080, 2160] as const;
export const resolutionLabel = (short: number) => (short >= 2160 ? "4K" : `${short}p`);

/** Short sides to choose from: never more than the source has. An odd source size (e.g. 1440) is offered as it is. */
export function resolutionsFor(source: Size): number[] {
  const short = Math.floor(Math.min(source.width, source.height) / 2) * 2;
  const options: number[] = RESOLUTIONS.filter((r) => r < short);
  return [...options, Math.min(short, 2160)];
}

/** booton_motor-onderhoud_kort-hook-a_9x16_4k.mp4 */
export function exportName(parts: { client: string; video: string; version: string; format: Format; short: number; extension: string; captions: boolean }): string {
  const names = [slug(parts.client), slug(parts.video), slug(parts.version), parts.format.replace(":", "x")];
  if (parts.extension !== "srt" && parts.extension !== "vtt") names.push(resolutionLabel(parts.short).toLowerCase());
  if (!parts.captions) names.push("zonder-captions");
  return `${names.join("_")}.${parts.extension}`;
}

export type Quality = "hoog" | "middel" | "laag";
/**
 * Video bits per second. "Hoog" is at least what the source has for the pixels that are kept, plus 15% because
 * encoding again costs something, and never below what a clean H.264 picture with sharp captions needs.
 */
export function videoBitrate(quality: Quality, source: Size & { bitrate: number; fps: number }, out: Size, codec: "avc" | "hevc"): number {
  const pixels = out.width * out.height;
  const share = Math.min(1, pixels / (source.width * source.height));
  const floor = pixels * Math.min(source.fps, 60) ** 0.75 * (codec === "hevc" ? 0.3 : 0.45);
  const high = Math.min(Math.max(source.bitrate * share * (codec === "avc" ? 1.15 : 1), floor), 120_000_000);
  return Math.round(quality === "hoog" ? high : quality === "middel" ? Math.min(high, floor * 0.8) : Math.min(high, floor * 0.4));
}
