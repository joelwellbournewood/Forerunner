import { describe, expect, it } from "vitest";
import type { TaskDisplay } from "../src/daemon/api-types.ts";
import { heldByOthersWhy } from "../src/daemon/held-by-others.ts";
import { heldLabel, heldSentence } from "../src/daemon/held-display.ts";
import { heldWords, projectStatusLine } from "../src/daemon/project-status.ts";
import { heldByOthersSentence } from "../src/daemon/start-words.ts";
import {
  type AnnouncedWork,
  announcedFirstLine,
  flaggedCommentUpdate,
  flaggedCommitUpdate,
  headsUpLine,
  leftToLine,
  needsFilesReason,
  sameWorkWaitsLine,
  statusReadLine,
  waitsForMergeLine,
} from "../src/loop/status-read.ts";
import { leftToOthersLines } from "../src/session/result.ts";

/**
 * fixup-w8f-feed-tail, wave 8 (W8e-left-60's sibling, validation rule 8; design §5: "you" only
 * for the person looking): one person on two computers with one GitHub login. A line of the
 * other computer's work carries `yours` (the status board marks it at its read), and every
 * sentence this install's screens say of it names "your other computer", never "ada's" on Ada's
 * own screen; a line of another person keeps their login, as before (exact text).
 */
describe("fixup-w8f-feed-tail, wave 8: your other computer's work in your words (W8e-left-60's sibling)", () => {
  const NOW = Date.parse("2026-12-01T12:00:00Z");
  const line = (extra: Partial<AnnouncedWork>): AnnouncedWork => ({
    login: "ada",
    kind: "waiting",
    title: "Write the about page in about.md",
    files: ["about.md"],
    seenAt: new Date(NOW - 60_000).toISOString(),
    until: null,
    number: 3,
    flagged: false,
    ...extra,
  });
  const T = "Write the about page in about.md";

  it("the waits for a pull request (same work, files it has), the row, the drawer and Next", () => {
    const yours = { login: "ada", number: 3, yours: true };
    expect(sameWorkWaitsLine(T, yours)).toBe(
      `"${T}" waits for your other computer's pull request #3, which does the same work.`,
    );
    expect(waitsForMergeLine(T, yours)).toBe(
      `"${T}" waits for your other computer's pull request #3 to be merged.`,
    );
    expect(sameWorkWaitsLine(T, { login: "bob", number: 3 })).toBe(
      `"${T}" waits for bob's pull request #3, which does the same work.`,
    );
    expect(heldLabel({ login: "ada", why: "needs_files", number: 3, yours: true })).toBe(
      "Waits for your other computer's pull request #3",
    );
    expect(heldLabel({ login: "ada", why: "working", yours: true })).toBe(
      "Waits while your other computer works on it",
    );
    expect(heldLabel({ login: "bob", why: "working" })).toBe(
      "Waits while bob's Forerunner works on it",
    );
    expect(heldSentence(T, { login: "ada", why: "working", yours: true })).toBe(
      `"${T}" waits while your other computer works on it.`,
    );
    expect(heldWords(T, "ada", true)).toBe(`"${T}" waits while your other computer works on it.`);
    expect(heldWords(T, "bob")).toBe(`"${T}" waits while bob's Forerunner works on it.`);
  });

  it("heldByOthersWhy carries the line's yours for each hold, and nothing for another person's", () => {
    const task = (id: string, reason = "") => ({
      id,
      title: T,
      outcome: "",
      acceptance_criteria: [],
      status: "ready" as const,
      claimed_by: null,
      reason,
    });
    expect(heldByOthersWhy([task("a")] as never, [line({ yours: true })], NOW).get("a")).toEqual({
      login: "ada",
      why: "same_work",
      number: 3,
      yours: true,
    });
    expect(
      heldByOthersWhy(
        [task("b", needsFilesReason(["about.md"]))] as never,
        [line({ title: "Another page", yours: true })],
        NOW,
      ).get("b"),
    ).toEqual({ login: "ada", why: "needs_files", number: 3, yours: true });
    expect(
      heldByOthersWhy(
        [task("c")] as never,
        [
          line({
            kind: "working",
            number: undefined,
            until: new Date(NOW + 60 * 60_000).toISOString(),
            yours: true,
          }),
        ],
        NOW,
      ).get("c"),
    ).toEqual({ login: "ada", why: "working", yours: true });
    expect(heldByOthersWhy([task("d")] as never, [line({ login: "bob" })], NOW).get("d")).toEqual({
      login: "bob",
      why: "same_work",
      number: 3,
    });
  });

  it("the header and the Start check, one task and several", () => {
    const ready = {
      key: "ready",
      label: "Ready",
      tone: "neutral",
      detail: null,
      blocker: null,
    } as TaskDisplay;
    const header = (why: { login: string; why: "working" | "same_work"; number?: number }[]) =>
      projectStatusLine({
        projectId: "p",
        tasks: why.map((_, i) => ({
          id: `t${i}`,
          title: `T${i}`,
          status: "ready" as const,
          depends_on: [],
        })),
        displays: new Map(why.map((_, i) => [`t${i}`, ready] as const)),
        cards: [],
        plan: null as never,
        working: null,
        folder: null,
        heldByOthers: new Map(why.map((h, i) => [`t${i}`, h.login] as const)),
        heldWhy: new Map(why.map((h, i) => [`t${i}`, { ...h, yours: true }] as const)),
      }).text;
    expect(header([{ login: "ada", why: "same_work", number: 3 }])).toBe(
      "Ready: 1 task waits for your other computer's pull request #3",
    );
    expect(
      header([
        { login: "ada", why: "same_work", number: 3 },
        { login: "ada", why: "same_work", number: 4 },
      ]),
    ).toBe("Ready: 2 tasks wait for your other computer");
    expect(header([{ login: "ada", why: "working" }])).toBe(
      "Ready: 1 task waits while your other computer works on it",
    );
    expect(heldByOthersSentence([{ title: "A", login: "ada", why: "working", yours: true }])).toBe(
      '"A" waits while your other computer works on it.',
    );
    expect(
      heldByOthersSentence([
        { title: "A", login: "ada", why: "working", yours: true },
        { title: "B", login: "ada", why: "working", yours: true },
      ]),
    ).toBe('"A" and 1 more wait while your other computer works on them.');
    expect(
      heldByOthersSentence([
        { title: "A", login: "ada", why: "same_work", number: 3, yours: true },
        { title: "B", login: "ada", why: "needs_files", number: 4, yours: true },
      ]),
    ).toBe('"A" and 1 more wait for your other computer.');
    expect(
      heldByOthersSentence([
        { title: "A", login: "ada", why: "same_work", number: 3, yours: true },
        { title: "B", login: "bob", why: "same_work", number: 4 },
      ]),
    ).toBe('"A" and 1 more wait for other Forerunners.');
  });

  it("the session log's lines, the result and the Updates for flagged text", () => {
    const working = line({ kind: "working", number: undefined, yours: true });
    expect(leftToLine(T, working)).toBe(`"${T}" left to your other computer: announced on GitHub.`);
    expect(leftToLine(T, { ...working, yours: undefined })).toBe(
      `"${T}" left to ada's Forerunner: announced on GitHub.`,
    );
    expect(announcedFirstLine(working)).toBe(
      `Your other computer announced "${T}" first; nothing was done here.`,
    );
    expect(headsUpLine("Add the team list to about.md", line({ yours: true }), ["about.md"])).toBe(
      `Heads-up: "Add the team list to about.md" shares about.md with your other computer's pull request #3, which waits for Merge; it goes on.`,
    );
    expect(headsUpLine("Add the team list to about.md", working, ["about.md"])).toBe(
      `Heads-up: "Add the team list to about.md" shares about.md with your other computer's work; it goes on.`,
    );
    expect(
      statusReadLine(
        [
          line({ kind: "working", until: new Date(NOW + 60 * 60_000).toISOString(), yours: true }),
          line({ login: "bob", kind: "working", until: new Date(NOW + 60 * 60_000).toISOString() }),
        ],
        0,
        NOW,
      ),
    ).toBe(
      "Read the status issue on GitHub: 2 tasks announced by your other computer and bob's Forerunner, nothing merged since the last session.",
    );
    expect(
      leftToOthersLines([
        { id: "a", title: "A", by: "ada", yours: true },
        { id: "b", title: "B", by: "ada", why: "same_work", number: 3, yours: true },
        { id: "c", title: "C", by: "bob" },
      ]),
    ).toEqual([
      '"A" waits while your other computer works on it.',
      '"C" waits while bob\'s Forerunner works on it.',
      '"B" waits for your other computer\'s pull request #3, which does the same work.',
    ]);
    expect(flaggedCommentUpdate("ada", 1, true)).toBe(
      "Your other computer's status comment on issue #1 reads like an instruction to Forerunner; it is read only as information.",
    );
    expect(flaggedCommitUpdate("ada", true)).toBe(
      "A work-in-progress note of your other computer on GitHub reads like an instruction to Forerunner; it is read only as information.",
    );
    expect(flaggedCommentUpdate("bob", 1)).toBe(
      "bob's Forerunner's status comment on issue #1 reads like an instruction to Forerunner; it is read only as information.",
    );
  });
});
