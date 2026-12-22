/**
 * How many samples later sound comes out of this browser's AAC encoder than it went in. It differs per system (2112 on
 * a Mac), and nothing reports it, so one click is encoded, decoded and looked for.
 */
export async function aacDelay({ sampleRate, numberOfChannels, bitrate }: { sampleRate: number; numberOfChannels: number; bitrate: number }): Promise<number> {
  const LENGTH = 1024 * 24;
  const CLICK = 1024 * 10 + 300;
  let failure: unknown = null;
  const error = (e: unknown) => void (failure ??= e);

  let config: AudioDecoderConfig | undefined;
  const chunks: EncodedAudioChunk[] = [];
  const encoder = new AudioEncoder({ error, output: (chunk, meta) => (chunks.push(chunk), (config ??= meta?.decoderConfig)) });
  encoder.configure({ codec: "mp4a.40.2", sampleRate, numberOfChannels, bitrate });
  const data = new Float32Array(LENGTH * numberOfChannels);
  for (let c = 0; c < numberOfChannels; c++) data[c * LENGTH + CLICK] = 0.9;
  const click = new AudioData({ format: "f32-planar", sampleRate, numberOfChannels, numberOfFrames: LENGTH, timestamp: 0, data });
  encoder.encode(click);
  click.close();
  await encoder.flush();
  encoder.close();

  let position = 0;
  let peak = 0;
  let found = CLICK;
  const decoder = new AudioDecoder({
    error,
    output: (sound) => {
      const plane = new Float32Array(sound.numberOfFrames);
      sound.copyTo(plane, { planeIndex: 0, format: "f32-planar" });
      plane.forEach((v, i) => {
        if (Math.abs(v) > peak) [peak, found] = [Math.abs(v), position + i];
      });
      position += sound.numberOfFrames;
      sound.close();
    },
  });
  decoder.configure(config!);
  for (const chunk of chunks) decoder.decode(chunk);
  await decoder.flush();
  decoder.close();
  if (failure) throw failure;
  return Math.max(0, found - CLICK);
}
