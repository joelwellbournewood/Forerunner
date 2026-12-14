import { afterEach, describe, expect, it } from "vitest";
import { closeWorlds, REPO, TESTER_TESTING, TESTS_TITLE, world } from "./intake-docs-world.ts";

afterEach(closeWorlds);

/**
 * F18 round 3 (U-107): the order table for a tests task added by hand after a docs pull request
 * of Forerunner's opened, on a main without docs/testing.md. Two starts: the plan approved with
 * no tests task (its docs pull request drafted docs/testing.md), and the plan rejected (the
 * rejection's docs pull request added docs/testing.md from the template). Then every order of:
 * X, the person adds the tests task (New task, specialist tester) and it runs (its branch made
 * by the PR executor, whose start rebuilds the docs pull request without the doc); T, Merge on
 * the tests task's pull request (after X); D, Merge on each of Forerunner's docs pull requests
 * open then (once, or twice with a G between and not last); G, a guide fact changes on main and
 * a session ends (at most once).
 */
const ORDERS: string[] = (() => {
  const out = new Set<string>();
  const arrange = (rest: string, made: string) => {
    if (!rest) out.add(made);
    for (const c of new Set(rest)) arrange(rest.replace(c, ""), made + c);
  };
  for (const set of ["XTD", "XTDG", "XTDDG"]) arrange(set, "");
  return [...out]
    .filter((o) => {
      if (o.indexOf("T") < o.indexOf("X")) return false;
      const first = o.indexOf("D");
      const second = o.indexOf("D", first + 1);
      if (second < 0) return true;
      return second !== o.length - 1 && o.slice(first, second).includes("G");
    })
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
})();

const STARTS = ["approved", "rejected"] as const;
const CASES = STARTS.flatMap((start) => ORDERS.map((order) => ({ start, order })));

describe("F18 round 3: every order of a tests task added later, the merges and the guide refresh ends with no conflict", {
  timeout: 180_000,
}, () => {
  it("the table holds every order: the task added before and after each merge, with and without a refresh", () => {
    expect(ORDERS).toHaveLength(19);
    for (const o of ["XTD", "XDT", "DXT", "GXTD", "XTGD", "DGXDT", "XDGDT"])
      expect(ORDERS).toContain(o);
    expect(CASES).toHaveLength(38);
  });

  it.each(CASES)(
    "plan $start, then $order: every pull request merges with no conflict, and main keeps the tester's docs/testing.md",
    async ({ start, order }) => {
      const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
      if (start === "approved") await w.approve();
      else await w.intake("Reject");
      let tests: number | null = null;
      // docs/testing.md as the tester's branch has it when its pull request is merged.
      let testerText: string | null = null;
      const merge = async (n: number, at: string) => {
        if (n === tests)
          testerText =
            (
              await w.github.getFile(
                REPO,
                "docs/testing.md",
                (
                  await w.github.getPullRequest(REPO, n)
                ).head.ref,
              )
            )?.content ?? null;
        const pressed = await w.press(n);
        expect(pressed.sentence, `${at}: Merge on #${n}`).not.toMatch(/conflict|clash/);
        expect((await w.row(n))?.merge?.sentence ?? "", `${at}: #${n}'s row`).not.toMatch(
          /conflict/,
        );
        expect((await w.github.getPullRequest(REPO, n)).merged, `${at}: #${n} merged`).toBe(true);
      };
      for (let i = 0; i < order.length; i += 1) {
        const at = `${start}, ${order.slice(0, i + 1)} of ${order}`;
        const step = order[i];
        if (step === "X") {
          await w.addTask(TESTS_TITLE, "tester");
          tests = (await w.runTask(TESTS_TITLE)).pr.number;
        } else if (step === "T") await merge(tests as number, at);
        else if (step === "D") {
          for (const p of await w.open()) if (p.number !== tests) await merge(p.number, at);
        } else await w.guideFactOnMainThenSessionEnd();
        for (const p of await w.open())
          expect(
            (await w.github.getPullRequest(REPO, p.number)).mergeable,
            `${at}: #${p.number} (${p.head.ref}) merges with main`,
          ).toBe(true);
      }
      for (const p of await w.open()) await merge(p.number, `${start}, ${order}, then the rest`);
      expect(await w.open()).toEqual([]);
      expect(testerText).toContain("`node --test`");
      expect(
        await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null),
      ).toBe(testerText);
    },
  );
});

/**
 * F18 round 4 (U-107): the orders with someone's own commit on Forerunner's open docs pull
 * request. P, someone pushes docs/notes.md to its branch on GitHub; G, the person turns Settings'
 * "Status issue on GitHub" off, a fact of the guide that pull request carries, so the refresh
 * pushes Forerunner's commit on top of P's (P before G; a fact read from the default branch's
 * files, a new test script, does not reach a docs branch older than it, so it would push
 * nothing there); X, the person adds the tests task and it runs; T, Merge on the tests task's pull request
 * (after X); then Merge on the docs pull request. From P on, the pull request is the person's too:
 * nothing of Forerunner's rebuilds, closes or replaces it, the person's file is on its branch
 * after every step, and its row never promises a rebuild. Merge on it merges when X came before P
 * (its start rebuilt the pull request without docs/testing.md while it was Forerunner's alone);
 * otherwise both added docs/testing.md, and its row says so in GitHub's words.
 */
const PERSON_ORDERS: string[] = (() => {
  const out = new Set<string>();
  const arrange = (rest: string, made: string) => {
    if (!rest) out.add(made);
    for (const c of new Set(rest)) arrange(rest.replace(c, ""), made + c);
  };
  arrange("PGXT", "");
  return [...out]
    .filter((o) => o.indexOf("P") < o.indexOf("G") && o.indexOf("X") < o.indexOf("T"))
    .sort();
})();
const PERSON_CASES = STARTS.flatMap((start) => PERSON_ORDERS.map((order) => ({ start, order })));
const NOTES = "# Notes\n\nThe person's own notes, pushed on GitHub.\n";

describe("F18 round 4: every order with someone's commit on the open docs pull request, the status issue switch's guide refresh on top, a tests task and its merge", {
  timeout: 180_000,
}, () => {
  it("the table holds every order of P before G and X before T", () => {
    expect(PERSON_ORDERS).toEqual(["PGXT", "PXGT", "PXTG", "XPGT", "XPTG", "XTPG"]);
    expect(PERSON_CASES).toHaveLength(12);
  });

  it.each(PERSON_CASES)(
    "plan $start, then $order: the person's file is never dropped, nothing is rebuilt or closed after it, and the docs pull request merges or says GitHub's words",
    async ({ start, order }) => {
      const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
      if (start === "approved") await w.approve();
      else await w.intake("Reject");
      const [docs] = await w.open();
      if (!docs) throw new Error("no docs pull request");
      let pushed = false;
      let tests: number | null = null;
      let saidBefore = 0;
      for (let i = 0; i < order.length; i += 1) {
        const at = `${start}, ${order.slice(0, i + 1)} of ${order}`;
        const step = order[i];
        if (step === "P") {
          await w.personPushes(docs.head.ref, { "docs/notes.md": NOTES });
          pushed = true;
          saidBefore = (await w.comments(docs.number)).length;
        } else if (step === "G") {
          const said = (await w.comments(docs.number)).length;
          await w.statusIssueOff();
          // The refresh reached the docs pull request: one comment, a commit on top of P's.
          expect(await w.comments(docs.number), `${at}: the refresh`).toHaveLength(said + 1);
          saidBefore = said + 1;
        } else if (step === "X") {
          await w.addTask(TESTS_TITLE, "tester");
          tests = (await w.runTask(TESTS_TITLE)).pr.number;
        } else {
          const pressed = await w.press(tests as number);
          expect(pressed.sentence, `${at}: Merge on the tests task's pull request`).not.toMatch(
            /conflict|clash/,
          );
          expect((await w.github.getPullRequest(REPO, tests as number)).merged, at).toBe(true);
        }
        expect((await w.github.getPullRequest(REPO, docs.number)).state, at).toBe("open");
        if (pushed) {
          expect(await w.prFiles(docs.number), `${at}: the person's file`).toContain(
            "docs/notes.md",
          );
          const after = (await w.comments(docs.number)).slice(saidBefore).join("\n");
          expect(after, `${at}: what Forerunner said on it`).not.toMatch(
            /Rebuilt on main|Closed by Forerunner|Replaced by #/,
          );
          expect((await w.row(docs.number))?.merge?.sentence ?? "", `${at}: its row`).not.toMatch(
            /clashes with|rebuilds/,
          );
        }
      }
      await w.press(docs.number);
      expect(await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content)).toBe(
        TESTER_TESTING,
      );
      if (order.indexOf("X") < order.indexOf("P")) {
        expect((await w.github.getPullRequest(REPO, docs.number)).merged).toBe(true);
        expect(await w.github.getFile(REPO, "docs/notes.md", "main").then((f) => f?.content)).toBe(
          NOTES,
        );
      } else {
        expect(await w.github.getPullRequest(REPO, docs.number)).toMatchObject({
          state: "open",
          merged: false,
        });
        expect(await w.prFiles(docs.number)).toContain("docs/notes.md");
        expect((await w.row(docs.number))?.merge?.sentence).toBe(
          `#${docs.number} conflicts with main: resolve the conflict on GitHub, then merge it.`,
        );
      }
    },
  );
});
