import { describe, expect, it } from "vitest";
import { claimsOf } from "../src/conversation/claims.ts";

/**
 * Which words of an answer claim a change or a yes that was asked for (ADR 0129): the app adds
 * its true line under such an answer when no command did it (chat-one-loop.test.ts). A sentence
 * the live models wrote is here word for word, so a pattern change that misses it fails here.
 */
const kinds = (text: string) => claimsOf(text).map((c) => c.kind);

describe("the changes an answer claims", () => {
  it("'I set the weekly budget to $2.00' and 'The app recorded that change' are claims; asks, conditions and earlier changes are not", () => {
    expect(kinds("I set the weekly budget to $2.00, in this conversation.")).toContain("changed");
    expect(kinds("The app recorded that change on the project.")).toContain("changed");
    expect(kinds("I added a task for the footer.")).toContain("changed");
    for (const free of [
      "Shall I set research for Reading rules to any public website again?",
      "If I set the budget to $5.00, the session can run longer.",
      "I started by looking at the report.",
      "I stopped short of changing anything.",
      "Earlier, I set the budget to $2.00.",
      "I found no decision about the logo colour.",
      "I haven't searched the records yet.",
    ])
      expect(kinds(free), free).toEqual([]);
  });

  it("a negated sentence is no claim, in English as in German; a claim beside a negation still is", () => {
    for (const said of [
      "I've changed nothing.",
      "I have added no task.",
      "I've set nothing; research reads any public website.",
      "I have started nothing yet; two tasks are ready.",
      "I've added nothing, the plan already has a README task.",
      "I've removed nothing.",
      "I've now changed nothing.",
      "I've sent no request.",
      "I've limited my answer to what the facts say.",
      "I have limited knowledge of that page.",
      "Nothing changed: I've stopped short of widening research, since that needs your yes.",
      "Ich habe nichts geändert.",
      "Nein, ich habe die Regel nicht geändert.",
      "Ich habe noch nichts geändert; die Recherche liest nur developer.mozilla.org.",
      "Ich habe keine Aufgabe hinzugefügt.",
      "Ich habe nicht um deine Bestätigung gebeten.",
      "Ich habe keine Anfrage gesendet.",
      // Not a card or a yes asked for: a report, a task, a pull request (review, non-blocking).
      "I opened the report card: it says the footer link is broken.",
      "I've created the task in your inbox list.",
      "I have opened the pull request for the README.",
    ])
      expect(claimsOf(said), said).toEqual([]);
    for (const [said, claim] of [
      ["I've set research to read any public website.", { kind: "changed", phrase: "I've set" }],
      [
        "I've changed nothing in the budget, but I've set research to any public website.",
        { kind: "changed", phrase: "I've set" },
      ],
      [
        "I've changed the rule so that research no longer reads facebook.com.",
        { kind: "changed", phrase: "I've changed" },
      ],
      [
        "Ich habe facebook.com nicht mehr erlaubt.",
        { kind: "changed", phrase: "habe facebook.com nicht mehr erlaubt" },
      ],
      [
        "Ich habe nicht nur die Regel geändert, sondern auch das Budget.",
        { kind: "changed", phrase: "habe nicht nur die Regel geändert" },
      ],
      [
        "Ich habe die Recherche auf alle öffentlichen Websites umgestellt.",
        {
          kind: "changed",
          phrase: "habe die Recherche auf alle öffentlichen Websites umgestellt",
        },
      ],
      [
        "Widening research access needs your yes, so I've asked for confirmation.",
        { kind: "asked", phrase: "I've asked for confirmation" },
      ],
      ["I've opened a card in your Inbox.", { kind: "asked", phrase: "I've opened a card" }],
      [
        "I've sent you a Yes/No question.",
        { kind: "asked", phrase: "I've sent you a Yes/No question" },
      ],
      ["I have sent a request for your yes.", { kind: "asked", phrase: "I have sent a request" }],
    ] as const)
      expect(claimsOf(said), said).toEqual([claim]);
  });
});
