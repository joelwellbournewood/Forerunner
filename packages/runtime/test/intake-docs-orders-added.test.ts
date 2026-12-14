import { afterEach, describe, expect, it } from "vitest";
import { closeWorlds, REPO, TESTS_TITLE, world } from "./intake-docs-world.ts";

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
