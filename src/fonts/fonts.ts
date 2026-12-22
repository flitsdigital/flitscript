import { useSyncExternalStore } from "react";
import { BUILT_IN_FONTS } from "./catalog";

/** `family` is what a style stores; `label` is what people see. An uploaded font belongs to one client. */
export type FontFamily = { family: string; label: string; weights: number[]; clientId: string | null };
type Source = string | ArrayBuffer;

// Uploaded fonts are kept here for this session; the client's media library keeps the files.
const custom = new Map<string, { label: string; clientId: string; fileKey: string | null; data: ArrayBuffer }>();
const loaded = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let snapshot = build();

function build(): FontFamily[] {
  return [
    ...BUILT_IN_FONTS.map((f) => ({ family: f.family, label: f.family, weights: Object.keys(f.weights).map(Number), clientId: null })),
    ...[...custom].map(([family, { label, clientId }]) => ({ family, label, weights: [400], clientId })),
  ];
}

/** The fonts a client can use: the built-in ones and its own. */
export function useFontFamilies(clientId: string): FontFamily[] {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
  return all.filter((f) => !f.clientId || f.clientId === clientId);
}

export function nearestWeight(family: string, weight: number): number {
  const weights = snapshot.find((f) => f.family === family)?.weights ?? [weight];
  return weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));
}

function sourceOf(family: string, weight: number): Source | undefined {
  return custom.get(family)?.data ?? BUILT_IN_FONTS.find((f) => f.family === family)?.weights[weight];
}

/**
 * Loads one font face. Captions must not be laid out before this resolves: layouts are cached per font metrics.
 * Built-in fonts are bundled with the app (no CDN), so export never falls back to another font.
 */
export function ensureFont(family: string, weight: number): Promise<void> {
  const w = nearestWeight(family, weight);
  const key = `${family}|${w}`;
  let promise = loaded.get(key);
  if (!promise) {
    const source = sourceOf(family, w);
    if (!source) return Promise.reject(new Error(`Onbekend lettertype: ${family}`));
    const face = new FontFace(family, typeof source === "string" ? `url(${source})` : source, { weight: String(w) });
    promise = face.load().then((f) => void document.fonts.add(f));
    promise.catch(() => loaded.delete(key));
    loaded.set(key, promise);
  }
  return promise;
}

/** What a worker needs to load the same face; URLs are made absolute because workers resolve them differently. */
export function fontSource(family: string, weight: number): { family: string; weight: number; source: Source } {
  const w = nearestWeight(family, weight);
  const source = sourceOf(family, w);
  if (!source) throw new Error(`Onbekend lettertype: ${family}`);
  return { family, weight: w, source: typeof source === "string" ? new URL(source, location.href).href : source };
}

const labelOf = (fileName: string) => fileName.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/["\\]/g, "").trim().slice(0, 80) || "Eigen font";
/** Two clients can both upload a "Brand.woff2", and one can be called like a built-in font, so the client is part of the name. */
export const customFamily = (clientId: string, fileName: string) => `${labelOf(fileName)} (${clientId.slice(0, 8)})`;
export const hasFile = (family: string, fileKey: string) => custom.get(family)?.fileKey === fileKey;

export const isKnownFamily = (family: string) => snapshot.some((f) => f.family === family);

/** Registers an uploaded .ttf/.otf/.woff/.woff2 and returns the family for in a style. `fileKey` is where it is stored, once it is. */
export async function addCustomFont(clientId: string, file: File, fileKey: string | null = null): Promise<string> {
  const family = customFamily(clientId, file.name);
  const data = await file.arrayBuffer();
  const face = new FontFace(family, data, { weight: "400" });
  document.fonts.add(await face.load()); // throws on files that are not a valid font
  custom.set(family, { label: labelOf(file.name), clientId, fileKey, data });
  loaded.set(`${family}|400`, Promise.resolve());
  snapshot = build();
  listeners.forEach((l) => l());
  return family;
}
