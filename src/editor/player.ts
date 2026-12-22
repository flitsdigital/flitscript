import { AudioBufferSink, VideoSampleSink, type Input, type VideoSample } from "mediabunny";
import { place, toSource, totalDuration, type Placed } from "../engine/timeline";
import type { Picture } from "../engine/render";
import type { Segment } from "../engine/types";
import { pictureOf, RemoteFile } from "../media/source";

/** Fade on both sides of a cut, so it doesn't click. The export uses the same. */
export const CUT_FADE = 0.005;
/** How far ahead sound is handed to the browser. */
const AUDIO_AHEAD = 0.6;
/** Frames decoded ahead; covers the jump to another place in the file at a cut. */
const FRAMES_AHEAD = 14;

export type PlayerClip = { id: string; key: string; size: number; fps: number; url: (fresh: boolean) => Promise<string> };
type Source = { key: string; fps: number; file: RemoteFile; input: Input; video: Promise<VideoSampleSink | null>; audio: Promise<AudioBufferSink | null> };
type Frame = { time: number; sample: VideoSample };

/**
 * Plays the edited timeline from the light copies. Sound is the clock: pictures follow it, and cuts are scheduled to
 * the sample, so what you hear is what the export gives.
 */
export class Player {
  private sources = new Map<string, Source>();
  private segments: Placed[] = [];
  private clips: readonly PlayerClip[] = [];
  private listeners = new Set<() => void>();
  private current: VideoSample | null = null;
  private context: AudioContext | null = null;
  /** Bumped by every play, pause and jump; loops from before that stop by themselves. */
  private run = 0;
  private wanted: number | null = null;
  private seeking = false;
  private closed = false;
  private position = 0;

  playing = false;
  duration = 0;
  /** Playing, but the picture or sound isn't there yet. */
  waiting = false;
  error: Error | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private emit() {
    for (const l of this.listeners) l();
  }

  get time() {
    return this.position;
  }
  get picture(): Picture | null {
    return this.current && pictureOf(this.current, false);
  }

  setClips(clips: readonly PlayerClip[]) {
    this.clips = clips;
    for (const [id, source] of this.sources) {
      if (clips.some((c) => c.id === id && c.key === source.key)) continue;
      source.input.dispose();
      source.file.close();
      this.sources.delete(id);
    }
    for (const clip of clips) {
      if (this.sources.has(clip.id)) continue;
      const file = new RemoteFile(clip.size, clip.url);
      const input = file.input();
      const video = input.getPrimaryVideoTrack().then((t) => t && new VideoSampleSink(t));
      const audio = input.getPrimaryAudioTrack().then((t) => t && new AudioBufferSink(t));
      // Whoever awaits these reports the error; closing the editor halfway is not one.
      for (const p of [video, audio]) p.catch(() => {});
      this.sources.set(clip.id, {
        key: clip.key,
        fps: clip.fps,
        file,
        input,
        video,
        audio,
      });
      // Whatever is on screen comes first; then the rest, so later jumps don't wait.
      setTimeout(() => void file.fill(), 1500);
    }
    this.seek(this.position);
  }

  /** After an error: opens the files afresh, as a failed one stays failed. */
  retry = () => {
    const { clips } = this;
    this.error = null;
    this.setClips([]);
    this.setClips(clips);
  };

  /** Call when the cuts change. Playback carries on from the same moment. */
  setSegments(segments: readonly Segment[]) {
    this.segments = place(segments);
    this.duration = totalDuration(segments);
    this.seek(Math.min(this.position, this.duration));
  }

  toggle = () => (this.playing ? this.pause() : this.play());

  play = () => {
    if (this.playing || !this.segments.length || this.closed) return;
    if (this.position >= this.duration - 0.02) this.position = 0;
    this.playing = true;
    this.start();
  };

  pause = () => {
    if (!this.playing) return;
    this.playing = false;
    this.waiting = false;
    this.run++;
    void this.context?.suspend();
    this.seek(this.position);
  };

  seek = (time: number) => {
    this.position = Math.min(Math.max(0, time), this.duration);
    if (this.playing) return this.start();
    this.wanted = this.position;
    void this.showWanted();
    this.emit();
  };

  /** One frame of the source back or forward. */
  step = (direction: 1 | -1) => {
    this.pause();
    const at = toSource(this.segments, this.position);
    const frame = 1 / (this.sources.get(at?.segment.clipId ?? "")?.fps ?? 25);
    // Aim at the middle of the frame, so rounding never shows the same one twice.
    const index = Math.floor(this.position / frame + 1e-3) + direction;
    this.seek((Math.max(0, index) + 0.5) * frame);
  };

  dispose() {
    this.closed = true;
    this.run++;
    this.playing = false;
    this.listeners.clear();
    this.show(null);
    for (const { input, file } of this.sources.values()) {
      input.dispose();
      file.close();
    }
    this.sources.clear();
    void this.context?.close();
  }

  private show(sample: VideoSample | null) {
    this.current?.close();
    this.current = sample;
  }
  private fail(error: unknown) {
    if (this.closed) return;
    console.error(error);
    this.error = error instanceof Error ? error : new Error(String(error));
    this.playing = false;
    this.waiting = false;
    this.run++;
    this.emit();
  }

  /** While paused: decodes one frame at a time, always the last one asked for. */
  private async showWanted() {
    if (this.seeking) return;
    this.seeking = true;
    try {
      while (this.wanted !== null && !this.closed) {
        const time = this.wanted;
        this.wanted = null;
        const run = this.run;
        const at = toSource(this.segments, time);
        const sink = at && (await this.sources.get(at.segment.clipId)?.video);
        if (!at || !sink) continue;
        // At the end of a segment its last frame shows, not the first one that was cut off.
        const sample = await sink.getSample(Math.min(at.clipTime, at.segment.out - 1e-3));
        if (!sample) continue;
        if (this.closed || run !== this.run) sample.close();
        else {
          this.error = null;
          this.show(sample);
          this.emit();
        }
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.seeking = false;
    }
  }

  private start() {
    const run = ++this.run;
    this.wanted = null;
    void this.playFrom(this.position, run).catch((e: unknown) => run === this.run && this.fail(e));
  }

  private async playFrom(from: number, run: number) {
    const alive = () => run === this.run && !this.closed;
    // A context per start: closing the old one drops every sound that was still scheduled.
    void this.context?.close();
    const context = (this.context = new AudioContext({ latencyHint: "interactive" }));
    await context.suspend();
    this.waiting = true;
    this.emit();

    const frames: Frame[] = [];
    let finished = false;
    let wake = () => {};
    const decode = async () => {
      for await (const frame of this.framesFrom(from)) {
        if (!alive()) return frame.sample.close();
        frames.push(frame);
        while (frames.length >= FRAMES_AHEAD && alive()) await new Promise<void>((r) => (wake = r));
      }
      finished = true;
    };
    const sound = this.scheduleSound(context, from, alive);
    const decoding = decode();
    decoding.catch((e: unknown) => alive() && this.fail(e));
    sound.done.catch((e: unknown) => alive() && this.fail(e));

    // Start when there is something to see and hear, not before.
    await sound.ready;
    while (alive() && !finished && frames.length < 3) await new Promise((r) => setTimeout(r, 8));
    if (!alive()) return cleanup();
    await context.resume();
    this.waiting = false;

    const tick = () => {
      if (!alive()) return cleanup();
      const now = from + Math.max(0, context.currentTime - (context.outputLatency || 0));
      let shown = false;
      while (frames[0] && frames[0].time <= now + 1e-3) {
        this.show(frames.shift()!.sample);
        shown = true;
      }
      if (shown) wake();
      this.position = Math.min(now, this.duration);
      if (now >= this.duration) {
        this.playing = false;
        this.run++;
        cleanup();
        void context.suspend();
      }
      this.emit();
      if (this.playing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    function cleanup() {
      for (const f of frames.splice(0)) f.sample.close();
      wake();
    }
  }

  private async *framesFrom(from: number): AsyncGenerator<Frame> {
    for (const segment of this.segments) {
      if (segment.end <= from + 1e-6) continue;
      const sink = await this.sources.get(segment.clipId)?.video;
      if (!sink) continue;
      const start = segment.in + Math.max(0, from - segment.at);
      for await (const sample of sink.samples(start, segment.out)) yield { time: Math.max(segment.at, segment.at + sample.timestamp - segment.in), sample };
    }
  }

  private scheduleSound(context: AudioContext, from: number, alive: () => boolean) {
    let markReady = () => {};
    const ready = new Promise<void>((r) => (markReady = r));
    const done = (async () => {
      for (const segment of this.segments) {
        if (segment.end <= from + 1e-6) continue;
        const sink = await this.sources.get(segment.clipId)?.audio;
        if (!sink) continue;
        const start = segment.in + Math.max(0, from - segment.at);
        // Context time of a moment in this clip.
        const when = (clipTime: number) => segment.at + (clipTime - segment.in) - from;
        const gain = context.createGain();
        gain.connect(context.destination);
        const a = Math.max(0, when(start));
        const b = when(segment.out);
        gain.gain.setValueAtTime(0, a);
        gain.gain.linearRampToValueAtTime(1, a + CUT_FADE);
        gain.gain.setValueAtTime(1, Math.max(a + CUT_FADE, b - CUT_FADE));
        gain.gain.linearRampToValueAtTime(0, b);
        for await (const { buffer, timestamp } of sink.buffers(start, segment.out)) {
          if (!alive()) return;
          const offset = Math.max(0, start - timestamp);
          const length = Math.min(buffer.duration, segment.out - timestamp) - offset;
          if (length > 0) {
            const node = context.createBufferSource();
            node.buffer = buffer;
            node.connect(gain);
            node.start(Math.max(0, when(timestamp + offset)), offset, length);
          }
          markReady();
          while (alive() && when(timestamp) - context.currentTime > AUDIO_AHEAD) await new Promise((r) => setTimeout(r, 60));
        }
      }
    })();
    // A video without sound has nothing to wait for.
    void done.then(markReady, markReady);
    return { ready, done };
  }
}
