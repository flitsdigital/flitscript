/** Compares as stored: the order of keys does not count and `undefined` is not there. */
export function same(a: unknown, b: unknown): boolean {
  const sorted = (value: unknown) => JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));
  return sorted(a) === sorted(b);
}
