import { describe, expect, it } from "vitest";
import { claimsOf, lookedUpNote } from "../src/conversation/claims.ts";

/**
 * live-early (run W8j, live checks E1, E2, E5): the claim patterns judge what the live models
 * wrote. Each line here is the live model's own sentence (or the shape it had), so a pattern
 * change that lets one through again fails here before the real-daemon cases
 * (apps/ui/test/real-daemon-chat-truth.test.ts) run.
 */

const kinds = (text: string, opts?: Parameters<typeof claimsOf>[1]) =>
  claimsOf(text, opts).map((c) => `${c.kind}${c.caveat ? ":caveat" : ""}`);

describe("live-early: claims the live models made", () => {
  // W8j-lce-absentwords (E1, E2): a recorded fact said to be missing, in words ABSENT did not know.
  it.each([
    "The README task has been renamed \"Write the guide\", and that task is merged. I don't have the exact merge date in front of me, so I'd need to look up the records to give you the day.",
    "I don't have the bakery's cost figures for that week. To get them I'd need to look up the spending records of that week for Bakery. Shall I do that?",
    "I'd need to look through the records to check. Should I do that?",
    "I don't have a font choice recorded for Quote Page in the current facts. I'd need to search the records for \"font\", and I can do that if you want.",
    "I don't have a record of a newsletter decision.",
    "I looked through the decisions recorded for Quote Page and found no decisions to check for conflicts.",
    "Dazu habe ich keine Angaben.",
    "Ich müsste in den Aufzeichnungen nachsehen.",
  ])("absent: %s", (said) => {
    expect(kinds(said)).toContain("absent");
  });

  // W8j-lce-absentwords: an offer to look that asks a bare yes is an absence claim only when the
  // reply says the looking it offers; "Shall I do that?" after a change offer stays an ask.
  it("a bare 'Shall I do that?' is an absence claim only beside words of looking", () => {
    expect(kinds("To check it I'd have to search. Shall I do that?")).toContain("absent");
    expect(kinds("I can raise the budget to CHF 5.00. Shall I do that?")).not.toContain("absent");
  });

  // W8j-lce-caveatabsent (E5): "I haven't checked the files" is a caveat, not "it is not there".
  it("'I haven't checked the files' is no absence claim; 'I haven't searched the records' is a caveat a read tool backs; the closer look's caveats are not judged", () => {
    expect(kinds("I'm going by the coder's report. I haven't checked the files.")).toEqual([]);
    expect(kinds("I haven't looked at the code itself.")).toEqual([]);
    expect(kinds("I haven't searched the records yet.")).toEqual(["absent:caveat"]);
    expect(kinds("I haven't checked.")).toEqual(["absent:caveat"]);
    expect(kinds("I haven't looked through the older sessions.")).toEqual(["absent:caveat"]);
    expect(kinds("I haven't searched the records yet.", { caveats: false })).toEqual([]);
    // A plain absence stays judged in the closer look.
    expect(kinds("I found no decision about the logo colour.", { caveats: false })).toEqual([
      "absent",
    ]);
  });

  // W8j-lce-budgetrecord (E1): the simple past and a made-up record are change claims.
  it("'I set the weekly budget to CHF 2.00' and 'The app recorded that change' are change claims; asks and conditions are not", () => {
    expect(kinds("I set the weekly budget to CHF 2.00, in this conversation.")).toContain(
      "changed",
    );
    expect(kinds("The app recorded that change on the project.")).toContain("changed");
    expect(kinds("I added a task for the footer.")).toContain("changed");
    for (const free of [
      "Shall I set research for Reading rules to any public website again?",
      "If I set the budget to CHF 5.00, the session can run longer.",
      "I started by looking at the report.",
      "I stopped short of changing anything.",
      "Earlier, I set the budget to CHF 2.00.",
    ])
      expect(kinds(free), free).not.toContain("changed");
  });

  // W8j-lce-absentwords: the app's own lookup, word for word (model-facing).
  it("lookedUpNote is the model-facing text, word for word", () => {
    expect(
      lookedUpNote("r1 [task, merged 4 Nov, Quote Page, strong] Write the guide: merged."),
    ).toBe(
      "The app looked it up with recall, with the person's words:\nr1 [task, merged 4 Nov, Quote Page, strong] Write the guide: merged.\nAnswer from these records and name their dates. Say that something is not recorded only when they do not hold it.",
    );
  });
});
