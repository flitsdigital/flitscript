/// <reference lib="webworker" />
import { ALL_FORMATS, AudioSampleSink, AudioSampleSource, BlobSource, BufferTarget, CanvasSource, Conversion, Input, Mp4OutputFormat, Output, StreamTarget, VideoSampleSink, WebMOutputFormat, type StreamTargetChunk } from "mediabunny";
import type { PrepareMessage, PrepareRequest, Strip } from "./prepare";
import type { VideoMeta } from "./probe";
import { openScratch } from "./scratch";
import { pictureOf } from "./source";

declare const self: DedicatedWorkerGlobalScope;
const post = (message: PrepareMessage) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<PrepareRequest>) => {
  const { file, meta, proxy: name } = event.data;
  try {
    post({ type: "audio", ...(await speech(file, meta?.startTime ?? 0)) });
    if (meta) post({ type: "done", ...(await proxy(file, meta, name)) });
  } catch (error) {
    console.error(error);
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};

/** What `api/transcribe` takes in one request; Vercel allows no more. */
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/**
 * Mono 16 kHz Opus, plenty for speech recognition. The file comes out about 4 kbps above the bitrate, so from 25 minutes
 * on the bitrate goes down a little to stay within one request.
 */
async function speech(file: Blob, startTime: number): Promise<{ audio: Blob | null; offset: number }> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return { audio: null, offset: 0 };
    const fits = (MAX_AUDIO_BYTES * 8 * 0.95) / (await input.computeDuration()) - 4000;
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new WebMOutputFormat(), target }),
      tracks: "primary",
      video: { discard: true },
      audio: { codec: "opus", numberOfChannels: 1, sampleRate: 16000, bitrate: Math.floor(Math.min(16_000, fits)) },
      showWarnings: false,
    });
    if (!conversion.isValid) return { audio: null, offset: 0 };
    await conversion.execute();
    return { audio: new Blob([target.buffer!], { type: "audio/webm" }), offset: (await track.getFirstTimestamp()) - startTime };
  } finally {
    input.dispose();
  }
}

const PEAKS_PER_SECOND = 100;
const STRIP_HEIGHT = 96;

/**
 * One pass over the source for everything the editor needs: a light 720p copy, a thumbnail, the filmstrip and the
 * waveform. The copy starts at 0 and keeps every frame at its own time, so a cut in the copy is the same cut in the
 * original.
 */
async function proxy(file: Blob, meta: VideoMeta, name: string): Promise<{ thumb: Blob; strip: Strip }> {
  const disk = await openScratch(name);
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = (await input.getPrimaryVideoTrack())!;
    const audio = await input.getPrimaryAudioTrack();
    const scale = Math.min(1, 720 / Math.min(meta.width, meta.height));
    const even = (x: number) => Math.max(2, Math.round((x * scale) / 2) * 2);
    const canvas = new OffscreenCanvas(even(meta.width), even(meta.height));
    const ctx = canvas.getContext("2d", { alpha: false })!;
    ctx.imageSmoothingQuality = "high";

    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write: (chunk) => void disk.write(chunk.data as Uint8Array<ArrayBuffer>, { at: chunk.position }) }), { chunked: true }),
    });
    const fps = meta.timing.averageFps || 30;
    const picture = new CanvasSource(canvas, { codec: "avc", bitrate: Math.round(2_500_000 * Math.max(1, fps / 30) ** 0.5), keyFrameInterval: 1 });
    output.addVideoTrack(picture);
    // Opus keeps its place exactly; AAC encoders shift the sound by ~44 ms.
    const sound = audio && (await audio.canDecode()) ? new AudioSampleSource({ codec: "opus", bitrate: 128_000, transform: { sampleRate: 48000, numberOfChannels: Math.min(2, audio.numberOfChannels) } }) : null;
    if (sound) output.addAudioTrack(sound);
    await output.start();

    const duration = meta.duration - meta.startTime;
    const peaks = new Float32Array(Math.ceil(duration * PEAKS_PER_SECOND));
    const frames: string[] = [];
    const count = Math.max(1, Math.min(240, Math.ceil(duration)));
    const small = new OffscreenCanvas(Math.max(1, Math.round((STRIP_HEIGHT * canvas.width) / canvas.height)), STRIP_HEIGHT);
    const smallCtx = small.getContext("2d", { alpha: false })!;
    // Not the very first frame: that one is often black or mid-blink.
    const thumbAt = Math.min(1, duration * 0.2);
    let thumb: Blob | null = null;

    async function pictures() {
      let reported = 0;
      for await (const sample of new VideoSampleSink(video).samples()) {
        const at = sample.timestamp - meta.startTime;
        const { duration: length } = sample;
        if (at + length <= 0) {
          sample.close();
          continue;
        }
        pictureOf(sample, meta.hdr).draw(ctx, 0, 0, canvas.width, canvas.height);
        sample.close();
        await picture.add(Math.max(0, at), length || 1 / fps);
        if (!thumb && at >= thumbAt) thumb = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
        while (frames.length < count && at + length >= ((frames.length + 0.5) * duration) / count) {
          smallCtx.drawImage(canvas, 0, 0, small.width, small.height);
          frames.push(await dataUrl(await small.convertToBlob({ type: "image/jpeg", quality: 0.7 })));
        }
        if (at - reported > duration / 100) {
          reported = at;
          post({ type: "progress", progress: Math.min(1, at / duration) });
        }
      }
      thumb ??= await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
      picture.close();
    }

    async function sounds() {
      if (!sound || !audio) return;
      let plane = new Float32Array(0);
      for await (const sample of new AudioSampleSink(audio).samples()) {
        const at = sample.timestamp - meta.startTime;
        if (plane.length < sample.numberOfFrames) plane = new Float32Array(sample.numberOfFrames);
        sample.copyTo(plane, { planeIndex: 0, format: "f32-planar" });
        for (let i = 0; i < sample.numberOfFrames; i += 8) {
          const bucket = Math.floor((at + i / sample.sampleRate) * PEAKS_PER_SECOND);
          if (bucket >= 0 && bucket < peaks.length) peaks[bucket] = Math.max(peaks[bucket]!, Math.abs(plane[i]!));
        }
        sample.setTimestamp(Math.max(0, at));
        await sound.add(sample);
        sample.close();
      }
      sound.close();
    }

    await Promise.all([pictures(), sounds()]);
    await output.finalize();
    disk.flush();
    const max = peaks.reduce((a, b) => Math.max(a, b), 1e-4);
    return {
      thumb: thumb!,
      strip: { frames, frameWidth: small.width, peaksPerSecond: PEAKS_PER_SECOND, peaks: Array.from(peaks, (p) => Math.round((p / max) * 100)) },
    };
  } finally {
    disk.close();
    input.dispose();
  }
}

async function dataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:${blob.type};base64,${btoa(binary)}`;
}
