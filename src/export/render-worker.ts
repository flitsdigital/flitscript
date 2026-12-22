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
  type VideoSample,
} from "mediabunny";
import { renderFrame } from "../engine/render";
import { buildScene } from "../engine/scene";
import { joined } from "../engine/timeline";
import type { VideoMeta } from "../media/probe";
import { openScratch } from "../media/scratch";
import { pictureOf, streamInput } from "../media/source";
import { aacDelay } from "./aac-delay";
import { relabelBt709, transferOf } from "./color";
import { mainClip } from "./plan";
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
  const segments = joined(scene.segments);
  const sources = new Map<string, Source>(clips.map((c) => [c.id, { ...c, input: streamInput(c.url, c.size) }]));
  const disk = await openScratch(file);
  try {
    disk.truncate(0);
    const only = sources.get(segments[0]!.clipId)!;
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
    const transfer = transferOf(mainClip(clips, segments).meta);
    const picture = new CanvasSource(canvas, {
      codec,
      bitrate,
      keyFrameInterval: 2,
      latencyMode: "quality",
      // Without it Chrome assumes 30 frames per second and spends far too much on a 50 or 60 fps video.
      onEncoderConfig: (config) => void (config.framerate = fps),
      onEncodedPacket: (_, meta) => {
        const config = meta?.decoderConfig;
        if (config?.colorSpace) config.colorSpace = { ...config.colorSpace, transfer };
        if (config?.description && transfer === "bt709") config.description = relabelBt709(config.description);
      },
    });
    output.addVideoTrack(picture);
    const sound = copy ? copied(copy, only.meta.startTime) : await mixed(sources, segments, scene.duration);
    if (sound) output.addAudioTrack(sound.source);
    await output.start();

    type Shot = { sample: VideoSample; at: number };
    let reported = 0;
    /** Draws a source frame for as long as it stays up. */
    async function show({ sample, at }: Shot, until: number, hdr: VideoMeta["hdr"]) {
      // Every frame keeps its own moment. One that stays up long (a still, a screen recording) is drawn again
      // in between, or the captions would stand still along with it.
      const times = captions && until - at > 0.1 ? Math.round((until - at) * 30) : 1;
      const step = (until - at) / times;
      for (let i = 0; i < times && step > 0; i++) {
        const time = at + i * step;
        renderFrame(ctx, time, scene, pictureOf(sample, hdr), size, { captions });
        await picture.add(time, step);
        if (time - reported > scene.duration / 200) {
          reported = time;
          post({ type: "progress", progress: Math.min(1, time / scene.duration) });
        }
      }
      sample.close();
    }

    async function pictures() {
      const quarter = 0.25 / fps;
      for (const segment of segments) {
        const { input, meta } = sources.get(segment.clipId)!;
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error("Een opname heeft geen beeld.");
        const from = meta.startTime + segment.in;
        // A frame is shown until the next one, so the last holds when the sound outlasts the picture.
        let shot: Shot | null = null;
        let sliver: VideoSample | null = null;
        for await (const sample of new VideoSampleSink(track).samples(from, meta.startTime + segment.out)) {
          const at: number = shot ? segment.at + (sample.timestamp - from) : segment.at;
          // Slivers at a cut go, they would show as a stutter.
          if (!shot && sample.timestamp + sample.duration - from < quarter) {
            sliver?.close();
            sliver = sample;
          } else if (shot && segment.end - at < quarter) sample.close();
          else {
            if (shot) await show(shot, at, meta.hdr);
            shot = { sample, at };
          }
        }
        // Nothing but a sliver: a piece from after the last frame.
        if (!shot && sliver) shot = { sample: sliver, at: segment.at };
        else sliver?.close();
        if (!shot) throw new Error("Een stuk van de video kon niet worden gelezen.");
        await show(shot, segment.end, meta.hdr);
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
