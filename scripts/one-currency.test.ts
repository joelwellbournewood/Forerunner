import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain script without types
import { ALLOWED, secondCurrencyLines } from "./one-currency.mjs";

const lines = (text: string): number[] =>
  secondCurrencyLines(text).map((l: [number, string]) => l[0]);

describe("one currency (ADR 0128)", () => {
  it("finds a franc figure in a sentence, a field, a name and a rate", () => {
    for (const bad of [
      'const ask = "about CHF 0.40";',
      "budget_chf_micro: 5,",
      "const spentChfMicro = 1;",
      "chfPerUsd(day)",
      "// cut to whole centimes",
      "// at the day's rate",
      "20 francs",
    ])
      expect(lines(bad), bad).toEqual([1]);
  });

  it("leaves dollars and the names of old log entries alone", () => {
    expect(
      lines(
        '// w8j-start-truth (W8j-chf-queuedstart): kept\nconst ask = "about $0.40";\nbranchFor(task)',
      ),
    ).toEqual([]);
  });

  it("lets a file name another currency only while it does", () => {
    for (const file of Object.keys(ALLOWED))
      expect(lines(readFileSync(file, "utf8")).length, file).toBeGreaterThan(0);
  });
});
