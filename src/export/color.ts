import type { VideoMeta } from "../media/probe";

/**
 * The light curve an export says it has. Chrome labels everything drawn on a canvas sRGB while the values are still those
 * of the source, and Apple's players then show an ordinary bt709 video darker than the original. HDR was mapped to sRGB
 * by us, and a source that says sRGB is right already.
 */
export const transferOf = ({ hdr, colorSpace }: VideoMeta) => (hdr || colorSpace.transfer === "iec61966-2-1" ? "iec61966-2-1" : "bt709");

const bits = (bytes: Iterable<number>) => Array.from(bytes, (b) => b.toString(2).padStart(8, "0")).join("");
/** Primaries, light curve and matrix, as H.264 and HEVC both write them: bt709 with an sRGB curve. */
const SRGB_CURVE = bits([1, 13, 1]);

/** The same label inside the picture stream. Whoever encodes the video again (TikTok, Instagram) may read this one instead. */
export function relabelBt709(description: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  const bytes = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description);
  const fixed = bits(bytes).replace(SRGB_CURVE, bits([1, 1, 1]));
  return Uint8Array.from(bytes, (_, i) => parseInt(fixed.slice(i * 8, i * 8 + 8), 2));
}
