import { describe, expect, it } from "vitest";
import type { VideoMeta } from "../media/probe";
import { canCopySound, extensionFor, mainClip } from "./plan";

const clip = (id: string, codec: string | null, short = 1080) => ({ id, meta: { width: short, height: (short * 16) / 9, duration: 10.5, startTime: 0.5, audio: codec && { codec, sampleRate: 48000, channels: 2, canDecode: true } } as unknown as VideoMeta });
const whole = [{ id: "s", clipId: "a", in: 0, out: 10 }];

describe("sound of an export", () => {
  it("is copied when nothing was cut", () => {
    expect(canCopySound([clip("a", "aac")], whole)).toBe(true);
    expect(extensionFor([clip("a", "aac")], whole, "mp4")).toBe("mp4");
    expect(extensionFor([clip("a", "pcm-s16")], whole, "mp4")).toBe("mov");
  });
  it("is copied when the video was split but nothing went away", () => {
    expect(canCopySound([clip("a", "aac")], [{ ...whole[0]!, out: 4 }, { id: "t", clipId: "a", in: 4, out: 10 }])).toBe(true);
  });
  it("is encoded again after a cut, a trim or for a codec phones don't play", () => {
    expect(canCopySound([clip("a", "aac")], [{ ...whole[0]!, out: 4 }, { id: "t", clipId: "a", in: 5, out: 10 }])).toBe(false);
    expect(canCopySound([clip("a", "aac")], [{ ...whole[0]!, in: 0.2 }])).toBe(false);
    expect(canCopySound([clip("a", "opus")], whole)).toBe(false);
    expect(extensionFor([clip("a", "pcm-s16")], [{ ...whole[0]!, out: 4 }], "mp4")).toBe("mp4");
  });
  it("leaves a video without sound alone", () => expect(canCopySound([clip("a", null)], whole)).toBe(false));
});

it("measures by the sharpest recording that is used", () => {
  const clips = [clip("a", "aac"), clip("b", "aac", 2160), clip("c", "aac", 4320)];
  expect(mainClip(clips, [...whole, { id: "t", clipId: "b", in: 0, out: 1 }]).id).toBe("b");
});
