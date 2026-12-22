import { describe, expect, it } from "vitest";
import { extractRange, insertAt, MIN_SEGMENT, moveSegment, place, removeRange, snap, splitAt, toSource, toTimeline, totalDuration, trimSegment } from "./timeline";
import type { Segment } from "./types";

const segments: Segment[] = [
  { id: "a", clipId: "one", in: 0, out: 10 },
  { id: "b", clipId: "two", in: 5, out: 8 },
];

describe("time mapping", () => {
  it("goes there and back", () => {
    const placed = place(segments);
    for (const t of [0, 3.2, 9.99, 10, 11.5, 12.99]) {
      const { segment, clipTime } = toSource(placed, t)!;
      expect(toTimeline(placed, segment.clipId, clipTime)).toBeCloseTo(t, 6);
    }
  });
  it("gives a border to the segment that starts there and clamps past the end", () => {
    const placed = place(segments);
    expect(toSource(placed, 10)!.segment.id).toBe("b");
    expect(toSource(placed, 99)).toMatchObject({ clipTime: 8 });
    expect(toSource([], 1)).toBeNull();
  });
  it("knows what was cut", () => {
    expect(toTimeline(place(segments), "two", 2)).toBeNull();
  });
});

describe("cutting", () => {
  it("removes a range across a border", () => {
    const cut = removeRange(segments, 9, 11);
    expect(cut).toMatchObject([
      { clipId: "one", in: 0, out: 9 },
      { clipId: "two", in: 6, out: 8 },
    ]);
  });
  it("splits a segment when the middle goes, with unique ids", () => {
    const cut = removeRange(segments, 2, 4);
    expect(cut).toHaveLength(3);
    expect(new Set(cut.map((s) => s.id)).size).toBe(3);
    expect(totalDuration(cut)).toBeCloseTo(11);
  });
  it("never leaves an empty video or a flash", () => {
    expect(removeRange(segments, 0, 99)).toBe(segments);
    expect(removeRange(segments, 0.05, 9)[0]!.in).toBeCloseTo(9);
  });
  it("splits only where both halves are long enough", () => {
    expect(splitAt(segments, 4)).toHaveLength(3);
    expect(splitAt(segments, 0.05)).toBe(segments);
    expect(splitAt(segments, 10)).toBe(segments);
  });
  it("cut and paste moves a piece without changing the length", () => {
    const pieces = extractRange(segments, 2, 4);
    const moved = insertAt(removeRange(segments, 2, 4), 9, pieces);
    expect(totalDuration(moved)).toBeCloseTo(13);
    expect(toSource(place(moved), 9.5)).toMatchObject({ clipTime: 2.5 });
  });
  it("trims inside the clip and up to the piece next to it", () => {
    expect(trimSegment(segments, "b", "out", 99, 20)[1]!.out).toBe(20);
    expect(trimSegment(segments, "b", "in", 7.99, 20)[1]!.in).toBeCloseTo(8 - MIN_SEGMENT);
    const split = splitAt(segments, 4);
    expect(trimSegment(split, "a", "out", 9, 10)[0]!.out).toBe(4);
  });
  it("reorders and snaps", () => {
    expect(moveSegment(segments, "b", 0).map((s) => s.id)).toEqual(["b", "a"]);
    expect(snap(4.95, [1, 5, 9], 0.1)).toBe(5);
    expect(snap(4.5, [1, 5, 9], 0.1)).toBe(4.5);
  });
});

it("keeps its rules through any series of edits", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let current: readonly Segment[] = segments;
  for (let i = 0; i < 2000; i++) {
    const total = totalDuration(current);
    const [a, b] = [random() * total, random() * total].sort((x, y) => x - y) as [number, number];
    const pick = current[Math.floor(random() * current.length)]!;
    const roll = random();
    if (roll < 0.25) current = splitAt(current, a);
    else if (roll < 0.4) current = removeRange(current, a, Math.min(b, a + 1));
    else if (roll < 0.6) current = insertAt(current, b, extractRange(current, a, a + 0.8));
    else if (roll < 0.8) current = trimSegment(current, pick.id, random() < 0.5 ? "in" : "out", random() * 10, 10);
    else current = moveSegment(current, pick.id, Math.floor(random() * current.length));
    expect(current.length).toBeGreaterThan(0);
    expect(new Set(current.map((s) => s.id)).size).toBe(current.length);
    for (const s of current) {
      expect(s.out - s.in).toBeGreaterThanOrEqual(MIN_SEGMENT - 1e-5);
      expect(s.in).toBeGreaterThanOrEqual(0);
      expect(s.out).toBeLessThanOrEqual(10 + 1e-6);
    }
    if (current.length > 60) current = current.slice(0, 5);
  }
});
