import { describe, expect, it } from "vitest";
import { cancelledWorkWords } from "../src/daemon/cancel-words.ts";
import {
  folderPartlyBackWords,
  folderPutBackSentence,
  folderStuckSentence,
  folderTakenOutSentence,
  type KeptFile,
} from "../src/daemon/take-out-words.ts";

/** W1 (ADR 0127): why a file stays when a task's work is taken out, with what the person can do. */
const kept = (file: string, why: KeptFile["why"], more: Partial<KeptFile> = {}): KeptFile => ({
  ...{ file, why, beside: null, by: [] },
  ...more,
});
const takenOut = (files: string[], k: KeptFile[], left: string[] = []) =>
  folderTakenOutSentence("Add a menu", { files, kept: k, later: [], left });

describe("the words of Take this work out in a folder (W1)", () => {
  it("names the later work on the same lines, to be taken out first", () => {
    const k = kept("index.html", "lines", {
      by: ["Add a phone number"],
      beside: "index (before Add a menu).html",
    });
    expect(takenOut([], [k])).toBe(
      '"Add a menu" could not be taken out by itself. index.html stays as it is: "Add a phone number" changed the same lines later. Take that work out first; how it was before is in "index (before Add a menu).html".',
    );
    expect(takenOut(["a.css"], [{ ...k, beside: null, by: [] }])).toBe(
      'Took "Add a menu" out of the folder (1 file). index.html changed again since on the same lines, so it stays as it is.',
    );
  });

  it("says who changed a page the task made, and that it is the person's to delete", () => {
    expect(takenOut(["a.css"], [kept("about.html", "made")])).toBe(
      'Took "Add a menu" out of the folder (1 file). You changed about.html since, so it stays: delete it yourself if you do not want it.',
    );
    expect(takenOut([], [kept("a.html", "made"), kept("b.html", "made")])).toContain(
      "You changed a.html and b.html since, so they stay: delete them yourself if you do not want them.",
    );
  });

  it("says what is too big, what was deleted, and which folders of its commands stay", () => {
    expect(takenOut(["a"], [kept("film.mp4", "big")])).toContain(
      " film.mp4 is too big now to keep a copy of, so it stays as it is.",
    );
    expect(takenOut(["a"], [kept("old.html", "gone")])).toContain(
      " old.html was deleted since and stays deleted.",
    );
    expect(takenOut(["app.js"], [], ["node_modules"])).toBe(
      'Took "Add a menu" out of the folder (1 file). node_modules, made by its commands, stays: delete it yourself if you do not want it.',
    );
  });

  it("Put it back and Undo of a cancel say what did not go back", () => {
    const move = { files: ["new.html"], kept: [kept("about.html", "gone")] };
    expect(folderPutBackSentence("Two pages", move)).toBe(
      '"Two pages" is back in the folder (1 file). about.html was deleted since and stays deleted.',
    );
    expect(folderPartlyBackWords(move)).toBe(
      "What it changed is back in the folder (1 file). about.html was deleted since and stays deleted.",
    );
  });

  it("names the file another program holds", () => {
    expect(folderStuckSentence("Add a menu", false, "Preise.docx")).toBe(
      '"Add a menu" was not taken out, and nothing changed: Preise.docx may be open in another program. Close it and try again.',
    );
  });

  it("a cancel says when work stays, and how to remove it", () => {
    expect(cancelledWorkWords("paused", '"Add phone" built on it', null)).toBe(
      'its files stay in the folder: "Add phone" built on it. Take this work out removes them.',
    );
    expect(cancelledWorkWords("paused", "a.html changed since", null, true)).toBe(
      "its work so far is set aside; Undo brings it back. Some of it stays: a.html changed since.",
    );
  });
});
