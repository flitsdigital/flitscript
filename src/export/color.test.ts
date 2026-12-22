import { expect, it } from "vitest";
import type { VideoMeta } from "../media/probe";
import { relabelBt709, transferOf } from "./color";

it("gives an export the light curve of its source, so it looks the same outside the browser", () => {
  const meta = (transfer: string | null, hdr = false) => ({ hdr, colorSpace: { transfer } }) as unknown as VideoMeta;
  expect(transferOf(meta("bt709"))).toBe("bt709");
  expect(transferOf(meta(null))).toBe("bt709");
  expect(transferOf(meta("iec61966-2-1"))).toBe("iec61966-2-1");
  expect(transferOf(meta("hlg", true))).toBe("iec61966-2-1");
});

it("changes only the light curve inside the stream, wherever its bits start", () => {
  // 1, 13, 1 shifted by three bits, between other bits that must stay.
  expect([...relabelBt709(new Uint8Array([0x67, 0b10100000, 0b00100001, 0b10100000, 0b00110101, 0xff]))]).toEqual([0x67, 0b10100000, 0b00100000, 0b00100000, 0b00110101, 0xff]);
  expect([...relabelBt709(new Uint8Array([9, 0x67, 1, 1, 1, 9]).subarray(1, 5))]).toEqual([0x67, 1, 1, 1]);
});
