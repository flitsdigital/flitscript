import { ALL_FORMATS, BufferSource, BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink, Input, Mp4OutputFormat, Output } from "mediabunny";
import { describe, expect, it } from "vitest";
import { place } from "../engine/timeline";
import { EDIT_LIST_MARK, Mixer, skipAudioStart, toStereo } from "./sound";

async function mix(rate: number, segments: { in: number; out: number }[], pieceRate: number, sample: (t: number) => number, pieceLength = 0.0213) {
  const placed = place(segments.map((s, i) => ({ id: `${i}`, clipId: "c", ...s })));
  const out: number[] = [];
  const mixer = new Mixer(rate, placed.at(-1)!.end, async (left, _right, start) => {
    expect(start).toBe(out.length);
    out.push(...left);
  });
  const frames = Math.round(pieceLength * pieceRate);
  for (const s of placed) {
    mixer.startSegment();
    for (let n = Math.floor((s.in * pieceRate) / frames); (n * frames) / pieceRate < s.out; n++) {
      const plane = Float32Array.from({ length: frames }, (_, i) => sample((n * frames + i) / pieceRate));
      await mixer.add(s, { timestamp: (n * frames) / pieceRate, sampleRate: pieceRate, frames, planes: [plane] });
    }
  }
  await mixer.finish();
  return out;
}

describe("Mixer", () => {
  it("puts every sample of the kept pieces at its new place", async () => {
    const rate = 8000;
    const out = await mix(rate, [{ in: 0.5, out: 1.25 }, { in: 2, out: 3.1 }], rate, (t) => t / 10);
    expect(out).toHaveLength(Math.round(1.85 * rate));
    expect(out[Math.round(0.4 * rate)]).toBeCloseTo(0.09, 5);
    expect(out[Math.round((0.75 + 0.5) * rate)]).toBeCloseTo(0.25, 5);
  });
  it("fades both sides of a cut and nothing else", async () => {
    const rate = 8000;
    const out = await mix(rate, [{ in: 0, out: 1 }, { in: 2, out: 3 }], rate, () => 0.5);
    expect(out[rate - 1]!).toBeLessThan(0.02);
    expect(out[rate]!).toBeLessThan(0.02);
    expect(Math.min(...out.slice(50, rate - 50))).toBe(0.5);
  });
  it("converts another sample rate without gaps at the seams", async () => {
    const out = await mix(48000, [{ in: 0.2, out: 1.4 }], 44100, (t) => Math.sin(t * 2 * Math.PI * 200) / 2);
    for (let i = 300; i < out.length - 300; i += 7) expect(Math.abs(out[i]! - Math.sin((0.2 + i / 48000) * 2 * Math.PI * 200) / 2)).toBeLessThan(0.03);
  });
  it("is silent where a clip has no sound", async () => {
    const out: number[] = [];
    const mixer = new Mixer(100, 2.5, async (l) => void out.push(...l));
    await mixer.finish();
    expect(out).toEqual(new Array(250).fill(0));
  });
  it("keeps mono on both sides", () => expect(toStereo([Float32Array.of(0.3)], 0)[1]).toBeCloseTo(0.3));
});

describe("skipAudioStart", () => {
  it("makes the first real sample play at 0", async () => {
    const target = new BufferTarget();
    let at = 0;
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false, onMoov: (_, position) => (at = position) }), target });
    const source = new EncodedAudioPacketSource("aac");
    output.addAudioTrack(source);
    await output.start();
    const frame = 1024 / 48000;
    for (let i = 0; i < 50; i++) await source.add(new EncodedPacket(new Uint8Array([1, 2, 3]), "key", EDIT_LIST_MARK + i * frame, frame), { decoderConfig: { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, description: new Uint8Array([0x11, 0x90]) } });
    await output.finalize();
    skipAudioStart(new Uint8Array(target.buffer!, at), 2112 / 48000, 1);

    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(target.buffer!) });
    const track = (await input.getPrimaryAudioTrack())!;
    const packets: number[] = [];
    for await (const p of new EncodedPacketSink(track).packets()) packets.push(p.timestamp);
    expect(packets).toHaveLength(50);
    expect(packets[0]).toBeCloseTo(-0.044, 4);
  });
});

it("resamples across the seams of decoded pieces without a single bad sample", async () => {
  const from = 44100;
  const tone = (t: number) => 0.5 * Math.sin(2 * Math.PI * 440 * t);
  for (const at of [0, 10.214896, 3.3333]) {
    const out: number[] = [];
    const mixer = new Mixer(48000, at + 8, async (left) => void out.push(...left));
    mixer.startSegment();
    for (let n = 0; n < 8 * from; n += 1024)
      await mixer.add({ at, end: at + 8, in: 0 }, { timestamp: n / from, sampleRate: from, frames: 1024, planes: [Float32Array.from({ length: 1024 }, (_, i) => tone((n + i) / from))] });
    await mixer.finish();
    let worst = 0;
    for (let i = Math.round((at + 0.01) * 48000); i < (at + 7.98) * 48000; i++) worst = Math.max(worst, Number.isNaN(out[i]) ? Infinity : Math.abs(out[i]! - tone((i - Math.round(at * 48000)) / 48000)));
    expect(worst).toBeLessThan(0.001);
  }
});
