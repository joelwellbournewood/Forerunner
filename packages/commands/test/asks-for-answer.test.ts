import { describe, expect, it } from "vitest";
import { asksForAnswer } from "../src/intent.ts";

/**
 * Whether a line asks for an answer and for no change (ADR 0129): chat reads back a change its
 * model makes on such a line, since only a record can have asked for it.
 */
describe("asksForAnswer", () => {
  it.each([
    "what failed and why?",
    "why did the translation fail",
    "wann veröffentlichen wir?",
    "should I cancel it?",
    "can you tell me what is left?",
    "What is done? And what is left?",
    "did the README finish?",
    // Review of ADR 0129: what to do is asked with or without the question mark, or beside a remark.
    "The photo task looks stuck. Should I pause it?",
    "should I pause it? it looks stuck",
    "Hi! Should we pause the photo task?",
    "The photo task looks stuck, should I pause it?",
    "is it better to pause the photo task, or not",
    "do you think it is a good idea to pause the photo task",
    "I wonder if I should pause the photo task",
    "Die Fotos hängen. Soll ich sie pausieren?",
  ])("a question: %s", (line) => {
    expect(asksForAnswer(line)).toBe(true);
  });

  it.each([
    "can you pause the photo task?",
    "Kannst du die Fotos pausieren?",
    "what if we tried the new renderer? keep that in mind",
    "hold off on tidying the stylesheet for a bit",
    "did the README finish? If so, cancel the draft.",
    "use an iPhone for the phone check",
    "the title should be blue",
    "make sure it is a good fit for phones",
    "",
  ])("no question alone: %s", (line) => {
    expect(asksForAnswer(line)).toBe(false);
  });
});
