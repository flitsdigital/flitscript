import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink, type InputVideoTrack } from "mediabunny";
import { summarizeFrameTiming, type FrameTiming } from "./frame-timing";

export type VideoMeta = {
  fileName: string;
  fileSize: number;
  /** Display size, rotation applied. */
  width: number;
  height: number;
  codedWidth: number;
  codedHeight: number;
  rotation: number;
  codec: string;
  codecString: string | null;
  canDecode: boolean;
  timing: FrameTiming;
  frameCount: number;
  duration: number;
  /** First timestamp of the tracks an export keeps (primary video and audio); exports and subtitles start here at 0. */
  startTime: number;
  videoBitrate: number;
  totalBitrate: number;
  hdr: boolean;
  colorSpace: VideoColorSpaceInit;
  audio: { codec: string; sampleRate: number; channels: number; canDecode: boolean } | null;
};

export class ProbeError extends Error {}

export async function probe(file: File): Promise<VideoMeta> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    if (!(await input.canRead())) throw new ProbeError("Dit bestandsformaat wordt niet herkend.");
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new ProbeError("Dit bestand bevat geen videospoor.");
    const audio = await input.getPrimaryAudioTrack();

    // metadataOnly reads the sample table, not the frame data, so this stays fast for 4K files.
    const timestamps: number[] = [];
    for await (const packet of new EncodedPacketSink(video).packets(undefined, undefined, { metadataOnly: true })) {
      timestamps.push(packet.timestamp);
    }

    const [duration, startTime, stats, codecString, canDecode, colorSpace] = await Promise.all([
      input.computeDuration(),
      input.getFirstTimestamp(audio ? [video, audio] : [video]),
      video.computePacketStats(),
      video.getCodecParameterString(),
      video.canDecode(),
      video.getColorSpace(),
    ]);

    return {
      fileName: file.name,
      fileSize: file.size,
      width: video.displayWidth,
      height: video.displayHeight,
      codedWidth: video.codedWidth,
      codedHeight: video.codedHeight,
      rotation: video.rotation,
      codec: video.codec ?? "onbekend",
      codecString,
      canDecode,
      timing: summarizeFrameTiming(timestamps),
      frameCount: timestamps.length,
      duration,
      startTime: Math.max(0, startTime),
      videoBitrate: stats.averageBitrate,
      totalBitrate: (file.size * 8) / duration,
      hdr: isHdr(colorSpace.transfer ?? (canDecode ? await decodedTransfer(video) : null)),
      colorSpace,
      audio: audio && {
        codec: audio.codec ?? "onbekend",
        sampleRate: audio.sampleRate,
        channels: audio.numberOfChannels,
        canDecode: await audio.canDecode(),
      },
    };
  } finally {
    input.dispose();
  }
}

/** Only the light curve makes a picture HDR. Wide colours (Display P3) with a normal curve are SDR and need no correction. */
const isHdr = (transfer: string | null | undefined) => transfer === "pq" || transfer === "hlg";
/** Not every file says it in the container; the picture itself always knows. */
async function decodedTransfer(track: InputVideoTrack): Promise<string | null> {
  const sample = await new VideoSampleSink(track).getSample(await track.getFirstTimestamp());
  const transfer = sample?.colorSpace.transfer ?? null;
  sample?.close();
  return transfer;
}
