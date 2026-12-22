import { useEffect, useState } from "react";
import { must, supabase } from "../data/db";
import { readFile } from "../data/files";
import { DEFAULT_STYLE } from "../engine/presets";
import type { CaptionStyle } from "../engine/types";
import { addCustomFont, ensureFont, hasFamily, isKnownFamily } from "./fonts";

/** Makes a client's own fonts available. One broken file must not keep the editor closed. */
export async function loadClientFonts(clientId: string): Promise<void> {
  const fonts = await must(supabase.from("media_items").select("name, r2_key").eq("client_id", clientId).eq("type", "font"));
  await Promise.all(
    fonts.map(async ({ name, r2_key }) => {
      if (hasFamily(name)) return;
      try {
        await addCustomFont(new File([await readFile(r2_key)], name));
      } catch (error) {
        console.warn(`Font ${name} kon niet worden geladen`, error);
      }
    }),
  );
}

/** Whether a font can be drawn with. Captions stay away until then: a layout in the wrong font would be cached. */
export function useFont(family: string, weight: number): boolean {
  const key = `${family}|${weight}`;
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    const done = () => !stale && setReady(key);
    ensureFont(family, weight).then(done, done);
    return () => void (stale = true);
  }, [family, weight, key]);
  return ready === key;
}

/** A style whose uploaded font was deleted since falls back to the standard one, everywhere the same. */
export function withKnownFont(style: CaptionStyle): CaptionStyle {
  const known = isKnownFamily(style.font.family);
  return known ? style : { ...style, font: { ...style.font, family: DEFAULT_STYLE.font.family, weight: DEFAULT_STYLE.font.weight } };
}
