import { expect, it } from "vitest";
import { same } from "./same";

it("recognizes its own save, however the database ordered the keys", () => {
  expect(same({ a: 1, b: { c: [1, { x: 1, y: 2 }], d: undefined } }, { b: { c: [1, { y: 2, x: 1 }] }, a: 1 })).toBe(true);
  expect(same({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  expect(same("naam", "andere naam")).toBe(false);
});
