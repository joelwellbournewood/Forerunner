import { describe, expect, it } from "vitest";
import { languageAsked, languageOfLine } from "../src/conversation/line-language.ts";

/** ADR 0129: the app says which language the person's line is in; the model guessed it. */
describe("the language of the person's line", () => {
  it.each([
    ["hold off on tidying the stylesheet for a bit", "English"],
    ["did you change anything today?", "English"],
    ["try the translation again, and add a task to write the German strings first", "English"],
    ["what is left?", "English"],
    ["wie viele Aufgaben sind fertig?", "German"],
    ["Das Logo bleibt dunkelblau", "German"],
    ["pausiere die FAQ bitte", "German"],
    ["was kostet das noch?", "German"],
    ["qu'est-ce qui est fait dans ce projet ?", "French"],
    ["quante attività sono finite?", "Italian"],
    ["¿cuántas tareas quedan por hacer?", "Spanish"],
  ])("%s", (line, language) => {
    expect(languageOfLine(line)).toBe(language);
  });

  it("a title in quotes says nothing about the line around it", () => {
    expect(languageOfLine('pause "Die Seite für das Fest" for now')).toBe("English");
    expect(languageOfLine('mach "Write the guide for the shop" zuerst, bitte')).toBe("German");
  });

  it("a line too short to tell is left to the model; German names the form of address", () => {
    expect(languageAsked("Logo?")).toEqual({ heading: "its language", last: "" });
    expect(languageAsked("what is left?")).toEqual({ heading: "English", last: "" });
    expect(languageAsked("was ist noch offen?")).toEqual({
      heading: "German",
      last: '(Answer in German, with "du" unless they wrote "Sie".)',
    });
  });
});
