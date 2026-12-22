import type { CaptionStyle } from "./types";

const base: CaptionStyle = {
  font: { family: "Sora", weight: 800, size: 0.062 },
  lineHeight: 1.25,
  uppercase: false,
  align: "center",
  position: { x: 0.5, y: 0.62 },
  color: "#FFFFFF",
  stroke: null,
  shadow: null,
  box: { color: "#17171A", padding: 0.45, radius: 0.36 },
  active: { color: "#FFFFFF", box: { color: "#4C8DFF", padding: 0.22, radius: 0.2 } },
  future: { color: null, opacity: 1 },
  past: { color: null, opacity: 1 },
  accent: { color: "#7FB2FF", box: null },
  layout: { maxWords: 3, maxChars: 18, maxLines: 2, breakOnPause: true },
  animation: { in: "pop", out: "fade", duration: 0.2, per: "block" },
  progressBar: null,
};
const softShadow = { color: "#000000A6", blur: 0.3, offsetY: 0.06 };
const outline = { color: "#000000", width: 0.07 };

/** The gallery a new style starts from. */
export const PRESETS: readonly { id: string; name: string; style: CaptionStyle }[] = [
  { id: "bold", name: "Bold", style: base },
  {
    id: "caps",
    name: "Caps",
    style: { ...base, font: { family: "Montserrat", weight: 900, size: 0.075 }, uppercase: true, box: null, stroke: outline, active: { color: "#FF8A5B", box: null }, accent: { color: "#FF8A5B", box: null } },
  },
  {
    id: "rustig",
    name: "Rustig",
    style: {
      ...base,
      font: { family: "Inter", weight: 600, size: 0.05 },
      box: null,
      shadow: softShadow,
      active: null,
      accent: { color: "#FFFFFF", box: null },
      layout: { maxWords: 7, maxChars: 26, maxLines: 2, breakOnPause: true },
      animation: { in: "fade", out: "fade", duration: 0.15, per: "block" },
    },
  },
  {
    id: "woord-voor-woord",
    name: "Woord voor woord",
    style: { ...base, font: { family: "Poppins", weight: 800, size: 0.07 }, box: null, shadow: softShadow, active: null, accent: { color: "#FFD400", box: null }, layout: { ...base.layout, maxWords: 4 }, animation: { in: "pop", out: "fade", duration: 0.18, per: "word" } },
  },
  {
    id: "karaoke",
    name: "Karaoke",
    style: { ...base, font: { family: "Poppins", weight: 800, size: 0.068 }, uppercase: true, box: null, stroke: outline, active: { color: "#3DD68C", box: null }, future: { color: null, opacity: 0.55 }, accent: { color: "#3DD68C", box: null }, layout: { ...base.layout, maxWords: 4 }, animation: { ...base.animation, in: "fade", duration: 0.1 } },
  },
  {
    id: "markeerstift",
    name: "Markeerstift",
    style: { ...base, font: { family: "Montserrat", weight: 900, size: 0.07 }, uppercase: true, box: null, stroke: outline, active: { color: "#16161A", box: { color: "#FFD400", padding: 0.2, radius: 0.14 } }, accent: { color: "#FFD400", box: null } },
  },
  {
    id: "impact",
    name: "Impact",
    style: { ...base, font: { family: "Anton", weight: 400, size: 0.105 }, uppercase: true, lineHeight: 1.12, box: null, stroke: null, shadow: { color: "#000000CC", blur: 0.18, offsetY: 0.05 }, active: null, accent: { color: "#FF5A4F", box: null }, layout: { ...base.layout, maxWords: 2, maxChars: 14 }, animation: { ...base.animation, in: "slide-up" } },
  },
  {
    id: "bounce",
    name: "Bounce",
    style: { ...base, font: { family: "Lilita One", weight: 400, size: 0.08 }, box: null, stroke: { color: "#000000", width: 0.09 }, active: { color: "#7FE0FF", box: null }, accent: { color: "#FFE14D", box: null }, animation: { in: "bounce", out: "fade", duration: 0.25, per: "word" } },
  },
  {
    id: "ondertitel",
    name: "Ondertitel",
    style: { ...base, font: { family: "Roboto", weight: 700, size: 0.046 }, position: { x: 0.5, y: 0.74 }, box: { color: "#000000A6", padding: 0.35, radius: 0.16 }, active: null, accent: { color: "#FFFFFF", box: null }, layout: { maxWords: 10, maxChars: 32, maxLines: 2, breakOnPause: true }, animation: { in: "none", out: "none", duration: 0.1, per: "block" } },
  },
  {
    id: "redactie",
    name: "Redactie",
    style: { ...base, font: { family: "DM Serif Display", weight: 400, size: 0.078 }, lineHeight: 1.1, box: null, shadow: softShadow, active: null, accent: { color: "#FFD9A0", box: null }, layout: { ...base.layout, maxWords: 5, maxChars: 20 }, animation: { ...base.animation, in: "slide-up", duration: 0.25, per: "line" } },
  },
  {
    id: "neon",
    name: "Neon",
    style: { ...base, font: { family: "Space Grotesk", weight: 700, size: 0.07 }, uppercase: true, box: null, shadow: { color: "#C6FF0099", blur: 0.5, offsetY: 0 }, color: "#C6FF00", active: { color: "#FFFFFF", box: null }, accent: { color: "#FFFFFF", box: null }, past: { color: null, opacity: 0.7 }, animation: { ...base.animation, in: "fade" } },
  },
  {
    id: "strip",
    name: "Strip",
    style: { ...base, font: { family: "Bangers", weight: 400, size: 0.09 }, box: null, stroke: { color: "#000000", width: 0.09 }, color: "#FFE14D", active: { color: "#FFFFFF", box: null }, accent: { color: "#FF5A4F", box: null } },
  },
];

export const DEFAULT_STYLE = base;
