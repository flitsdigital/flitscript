import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Vercel does not bundle the functions: Node loads the files as they are and does not guess extensions.
it("serverbestanden importeren elkaar met .js", () => {
  const files = ["api", "server"].flatMap((dir) => readdirSync(dir).map((f) => `${dir}/${f}`));
  const wrong = files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/from "(\.\.?\/[^"]+)"/g)].filter((m) => !m[1]!.endsWith(".js")).map((m) => `${file}: ${m[1]}`));
  expect(wrong).toEqual([]);
});
