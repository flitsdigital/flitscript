import { describe, expect, it } from "vitest";
import { buildPrompt, validateRefinement, type RefineInput } from "./refine.js";

const texts = ["Heb", "je", "nou", "ook", "een", "truck", "vraag?", "Ad", "blu", "is", "geen", "brandstof."];
const input: RefineInput = { words: texts.map((text, i) => ({ id: `w${i}`, text })), glossary: ["AdBlue"] };

it("buildPrompt numbers the words", () => {
  const prompt = buildPrompt(input);
  expect(prompt).toContain("<glossary>\nAdBlue\n</glossary>");
  expect(prompt).toContain("5: truck");
});

describe("validateRefinement", () => {
  it("maps valid edits to word ids", () => {
    const r = validateRefinement(
      { corrections: [{ index: 2, text: "nu" }], merges: [{ indexes: [5, 6], text: "truckvraag?" }, { indexes: [7, 8], text: "AdBlue" }], notes: [" Let op: 'nou' is spreektaal. "] },
      input,
    );
    expect(r).toEqual({
      corrections: [{ wordId: "w2", text: "nu" }],
      merges: [
        { wordIds: ["w5", "w6"], text: "truckvraag?" },
        { wordIds: ["w7", "w8"], text: "AdBlue" },
      ],
      notes: ["Let op: 'nou' is spreektaal."],
    });
  });

  it("drops edits that would split words, overlap or point nowhere", () => {
    const r = validateRefinement(
      {
        corrections: [
          { index: 0, text: "Heb je" }, // would split
          { index: 99, text: "x" }, // missing index
          { index: 5, text: "trucks" }, // part of a merge
          { index: 1, text: "je" }, // unchanged
        ],
        merges: [
          { indexes: [5, 6], text: "truckvraag?" },
          { indexes: [6, 7], text: "x" }, // overlaps
          { indexes: [9, 11], text: "x" }, // not consecutive
        ],
        notes: [],
      },
      input,
    );
    expect(r.corrections).toEqual([]);
    expect(r.merges).toEqual([{ wordIds: ["w5", "w6"], text: "truckvraag?" }]);
  });

  it("rejects a malformed answer outright so the transcript stays untouched", () => {
    expect(() => validateRefinement({ corrections: "oops" }, input)).toThrow();
  });
});
