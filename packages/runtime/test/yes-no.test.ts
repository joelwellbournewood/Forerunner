import { describe, expect, it } from "vitest";
import { shortAnswer, startsWithYes } from "../src/conversation/yes-no.ts";

describe("the short answers people type (ADR 0129)", () => {
  it.each([
    "yes",
    "Yes!",
    "yes, go ahead",
    "yes please do",
    "yes please",
    "sure, do it",
    "ok do it",
    "OK",
    "okay then",
    "go ahead",
    "do it",
    "that's fine",
    "Yes, that's right.",
    "ja",
    "ja, los",
    "Ja bitte",
    "ja mach das",
    "klar, mach mal",
    "passt",
    "in Ordnung",
    "oui",
    "👍",
    "yes 👍",
  ])("%s is a yes", (line) => expect(shortAnswer(line)).toBe("yes"));

  it.each([
    "no",
    "No.",
    "nope",
    "no thanks",
    "ok, no",
    "no, don't",
    "don't",
    "never mind",
    "not now",
    "no wait, stop",
    "nein",
    "nein danke",
    "lieber nicht",
    "nein, lass es",
    "cancel",
    "stop",
    "abbrechen",
  ])("%s is a no", (line) => expect(shortAnswer(line)).toBe("no"));

  it.each([
    "undo",
    "undo that",
    "undo that please",
    "please undo the last change",
    "ok undo it",
    "take that back",
    "rückgängig",
    "rückgängig machen bitte",
    "mach das rückgängig",
    "Mach das bitte wieder rückgängig",
    "bitte mach das rückgängig",
  ])("%s takes it back", (line) => expect(shortAnswer(line)).toBe("undo"));

  it.each([
    "yes, but only to 160",
    "yes?",
    "is that a yes",
    "no problem",
    "kein Problem",
    "no, make it 200",
    "nein, Besucher zählen wollen wir nicht",
    "yes and rename the FAQ",
    "yes no",
    "do the footer first",
    "go on with the photo task",
    "stop the session on Bookshop",
    "undo the rename of the FAQ and the pause",
    "wait",
    "thanks",
    "great",
    "",
    "…",
  ])("%s is read by the model", (line) => expect(shortAnswer(line)).toBeNull());

  it("a longer line may start with a yes, and holds it back with its own words", () => {
    expect(startsWithYes("yes and rename the FAQ to Questions")).toBe(true);
    expect(startsWithYes("sure, raise it to 170 please")).toBe(true);
    expect(startsWithYes("ja, und benenne die FAQ um")).toBe(true);
    expect(startsWithYes("yes, but only to 160")).toBe(false);
    expect(startsWithYes("ja, aber erst morgen")).toBe(false);
    expect(startsWithYes("yes, is that what it costs?")).toBe(false);
    expect(startsWithYes("rename the FAQ, yes")).toBe(false);
    expect(startsWithYes("no, do it")).toBe(false);
  });
});
