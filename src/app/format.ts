export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** 0:07.4 — for the editor, where tenths matter. Rounds down, so it never shows a moment that hasn't come yet. */
export const preciseClock = (seconds: number) => {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6));
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")},${tenths % 10}`;
};
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const number = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 });
export function bytes(size: number): string {
  if (size < 1e6) return `${Math.max(1, Math.round(size / 1e3))} KB`;
  return size < 1e9 ? `${Math.round(size / 1e6)} MB` : `${number.format(size / 1e9)} GB`;
}

const day = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit" });
export function ago(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  const minutes = Math.floor((now - date.getTime()) / 60_000);
  if (minutes < 1) return "zojuist";
  if (minutes < 60) return `${minutes} min geleden`;
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return `vandaag ${time.format(date)}`;
  today.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString() ? `gisteren ${time.format(date)}` : `${day.format(date)} ${time.format(date)}`;
}

export function greeting(hour = new Date().getHours()): string {
  return hour < 6 ? "Goedenacht" : hour < 12 ? "Goedemorgen" : hour < 18 ? "Goedemiddag" : "Goedenavond";
}
