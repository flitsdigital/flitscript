/// <reference lib="webworker" />
import {
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  getFirstEncodableAudioCodec,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  VideoSampleSink,
  type Input,
  type InputAudioTrack,
  type StreamTargetChunk,
} from "mediabunny";
import { renderFrame } from "../engine/render";
import { buildScene } from "../engine/scene";
import { pictureOf, streamInput } from "../media/source";
import { aacDelay } from "./aac-delay";
import type { RenderClip, RenderMessage, RenderRequest } from "./render";
import { EDIT_LIST_MARK, Mixer, skipAudioStart } from "./sound";

declare const self: DedicatedWorkerGlobalScope;
const post = (message: RenderMessage) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<RenderRequest>) => {
  try {
    await run(data);
    post({ type: "done" });
  } catch (error) {
    console.error(error);
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};

type Source = RenderClip & { input: Input };

async function run({ file, scene: input, clips, fonts, size, codec, bitrate, fps, captions, copySound }: RenderRequest) {
  // Workers have their own fonts; captions must use the exact same faces as the preview.
  for (const font of fonts) {
    const face = new FontFace(font.family, typeof font.source === "string" ? `url(${font.source})` : font.source, { weight: String(font.weight) });
    self.fonts.add(await face.load());
  }
  const scene = buildScene(input);
  const sources = new Map<string, Source>(clips.map((c) => [c.id, { ...c, input: streamInput(c.url, c.size) }]));
  const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true });
  const disk = await (await directory.getFileHandle(file, { create: true })).createSyncAccessHandle();
  try {
    disk.truncate(0);
    const only = sources.get(scene.segments[0]!.clipId)!;
    const copy = copySound ? await only.input.getPrimaryAudioTrack() : null;
    let moov = { data: new Uint8Array(0), position: 0 };
    const options = { fastStart: false, onMoov: (data: Uint8Array, position: number) => void (moov = { data: data.slice(), position }) } as const;
    const output = new Output({
      format: copy?.codec?.startsWith("pcm") ? new MovOutputFormat(options) : new Mp4OutputFormat(options),
      target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write: (chunk) => void disk.write(chunk.data as Uint8Array<ArrayBuffer>, { at: chunk.position }) }), { chunked: true }),
    });

    const canvas = new OffscreenCanvas(size.width, size.height);
    const ctx = canvas.getContext("2d", { alpha: false })!;
    ctx.imageSmoothingQuality = "high";
    const picture = new CanvasSource(canvas, {
      codec,
      bitrate,
      keyFrameInterval: 2,
      latencyMode: "quality",
      // Without it Chrome assumes 30 frames per second and spends far too much on a 50 or 60 fps video.
      onEncoderConfig: (config) => void (config.framerate = fps),
    });
    output.addVideoTrack(picture);
    const sound = copy ? copied(copy, only.meta.startTime) : await mixed(sources, scene.segments, scene.duration);
    if (sound) output.addAudioTrack(sound.source);
    await output.start();

    async function pictures() {
      const quarter = 0.25 / fps;
      let reported = 0;
      for (const segment of scene.segments) {
        const { input, meta } = sources.get(segment.clipId)!;
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error("Een opname heeft geen beeld.");
        const from = meta.startTime + segment.in;
        let first = true;
        for await (const sample of new VideoSampleSink(track).samples(from, meta.startTime + segment.out)) {
          // Every frame keeps its own moment. Only slivers at a cut go, they would show as a stutter.
          const end = sample.timestamp + sample.duration;
          const at = first ? segment.at : segment.at + (sample.timestamp - from);
          if ((first && end - from < quarter) || (!first && segment.end - at < quarter)) {
            sample.close();
            continue;
          }
          first = false;
          renderFrame(ctx, at, scene, pictureOf(sample, meta.hdr), size, { captions });
          const length = Math.min(end - from + segment.at, segment.end) - at;
          sample.close();
          await picture.add(at, length > 0 ? length : 1 / fps);
          if (at - reported > scene.duration / 200) {
            reported = at;
            post({ type: "progress", progress: Math.min(1, at / scene.duration) });
          }
        }
        if (first) throw new Error("Een stuk van de video kon niet worden gelezen.");
      }
      picture.close();
    }

    const [, skip] = await Promise.all([pictures(), sound?.write() ?? null]);
    await output.finalize();
    if (skip) {
      skipAudioStart(moov.data, skip.seconds, skip.length);
      disk.write(moov.data, { at: moov.position });
    }
    disk.flush();
  } finally {
    disk.close();
    for (const s of sources.values()) s.input.dispose();
  }
}

/** What a player should leave out at the start, and how long the rest is. */
type Skip = { seconds: number; length: number };
type Sound = { source: EncodedAudioPacketSource | AudioSampleSource; write: () => Promise<Skip | null> };

/** The original sound, bit for bit. */
function copied(track: InputAudioTrack, startTime: number): Sound {
  const source = new EncodedAudioPacketSource(track.codec!);
  return {
    source,
    write: async () => {
      const decoderConfig = (await track.getDecoderConfig())!;
      const lead = startTime - (await track.getFirstTimestamp());
      // Sound that begins before the picture (AAC warm-up, mostly) is kept and skipped, so the first tone is whole.
      const shift = lead > 1e-4 ? lead + EDIT_LIST_MARK : 0;
      let end = 0;
      for await (const packet of new EncodedPacketSink(track).packets()) {
        const timestamp = Math.max(0, packet.timestamp - startTime + shift);
        end = timestamp + packet.duration;
        await source.add(packet.clone({ timestamp }), { decoderConfig });
      }
      source.close();
      return shift ? { seconds: lead, length: end - shift } : null;
    },
  };
}

/** The sound of the pieces that were kept, encoded again. Null when no clip has any. */
async function mixed(sources: Map<string, Source>, segments: ReturnType<typeof buildScene>["segments"], duration: number): Promise<Sound | null> {
  const tracks = new Map<string, InputAudioTrack>();
  for (const { clipId } of segments) {
    const track = tracks.has(clipId) ? null : await sources.get(clipId)!.input.getPrimaryAudioTrack();
    if (track && (await track.canDecode())) tracks.set(clipId, track);
  }
  if (!tracks.size) return null;
  const rate = [...tracks.values()].every((t) => t.sampleRate === 44100) ? 44100 : 48000;
  const encoding = { numberOfChannels: 2, sampleRate: rate, bitrate: 192_000 };
  const codec = await getFirstEncodableAudioCodec(["aac", "opus"], encoding);
  if (!codec) throw new Error("Deze browser kan geen geluid coderen.");
  const delay = codec === "aac" ? await aacDelay(encoding) : 0;
  const offset = delay ? EDIT_LIST_MARK : 0;
  const source = new AudioSampleSource({ codec, bitrate: encoding.bitrate });
  return {
    source,
    write: async () => {
      const emit = async (left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>, start: number) => {
        const data = new Float32Array(left.length * 2);
        data.set(left);
        data.set(right, left.length);
        const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: rate, timestamp: offset + start / rate });
        await source.add(sample);
        sample.close();
      };
      const mixer = new Mixer(rate, duration, emit);
      for (const segment of segments) {
        const track = tracks.get(segment.clipId);
        if (!track) continue;
        const { startTime } = sources.get(segment.clipId)!.meta;
        mixer.startSegment();
        for await (const sample of new AudioSampleSink(track).samples(startTime + segment.in, startTime + segment.out)) {
          const planes = Array.from({ length: sample.numberOfChannels }, (_, planeIndex) => {
            const plane = new Float32Array(sample.numberOfFrames);
            sample.copyTo(plane, { planeIndex, format: "f32-planar" });
            return plane;
          });
          await mixer.add(segment, { timestamp: sample.timestamp - startTime, sampleRate: sample.sampleRate, frames: sample.numberOfFrames, planes });
          sample.close();
        }
      }
      await mixer.finish();
      source.close();
      return delay ? { seconds: delay / rate, length: duration } : null;
    },
  };
}
