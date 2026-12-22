import { joined, place, totalDuration } from "../engine/timeline";
import type { Segment, Size } from "../engine/types";
import { videoBitrate, type Quality } from "../engine/output";
import type { VideoMeta } from "../media/probe";

export type ExportSettings = { kind: "mp4" | "srt" | "vtt"; captions: boolean; short: number; quality: Quality };
export const DEFAULT_SETTINGS: ExportSettings = { kind: "mp4", captions: true, short: 2160, quality: "hoog" };
export const QUALITY_LABEL: Record<Quality, string> = { hoog: "hoge kwaliteit", middel: "gemiddelde kwaliteit", laag: "klein bestand" };

type Clip = { id: string; meta: VideoMeta };

/** The recording an export takes its measures from: the sharpest one that is used. */
export function mainClip<T extends Clip>(clips: readonly T[], segments: readonly Segment[]): T {
  const used = clips.filter((c) => segments.some((s) => s.clipId === c.id));
  if (!used.length) throw new Error("Deze versie is leeg.");
  return used.reduce((best, c) => (Math.min(c.meta.width, c.meta.height) > Math.min(best.meta.width, best.meta.height) ? c : best));
}

/** Untouched sound can be copied bit for bit: one recording, from its first to its last moment, in a codec every phone plays. */
export function canCopySound(clips: readonly Clip[], segments: readonly Segment[]): boolean {
  const [only, ...rest] = joined(place(segments));
  const meta = clips.find((c) => c.id === only?.clipId)?.meta;
  if (!only || rest.length || !meta?.audio) return false;
  const { codec } = meta.audio;
  return only.in < 0.001 && only.out > meta.duration - meta.startTime - 0.001 && (codec === "aac" || codec.startsWith("pcm-s"));
}

/** Untouched PCM (DaVinci, cameras) only fits in a .mov. */
export const extensionFor = (clips: readonly Clip[], segments: readonly Segment[], kind: ExportSettings["kind"]) =>
  kind !== "mp4" ? kind : canCopySound(clips, segments) && clips.find((c) => c.id === segments[0]!.clipId)!.meta.audio!.codec.startsWith("pcm") ? "mov" : "mp4";

export function bitrateFor(meta: VideoMeta, size: Size, quality: Quality, codec: "avc" | "hevc") {
  return videoBitrate(quality, { width: meta.width, height: meta.height, bitrate: meta.videoBitrate, fps: meta.timing.averageFps || 30 }, size, codec);
}
/** Rough, for the dialog. */
export const estimateBytes = (meta: VideoMeta, segments: readonly Segment[], size: Size, quality: Quality) => ((bitrateFor(meta, size, quality, "avc") + 192_000) * totalDuration(segments)) / 8;
