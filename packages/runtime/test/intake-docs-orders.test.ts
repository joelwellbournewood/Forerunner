import { afterEach, describe, expect, it } from "vitest";
import { closeWorlds, REPO, TESTER_TESTING, world } from "./intake-docs-world.ts";

afterEach(closeWorlds);

/**
 * Every order of three events on a main without docs/testing.md, the tests task's pull request
 * already open: D, the person presses Merge on each of Forerunner's docs pull requests open then
 * (the plan's, and the guide's once a refresh opened it; "merge them when you like"); T, Merge
 * on the tests task's pull request; G, a guide fact changes on main (one more package.json
 * script) and a session ends (the guide refresh). T once, D once or twice (a second D only
 * where a G came before it, and not last: a last D is the final merge below), G up to twice.
 */
const ORDERS: string[] = (() => {
  const out = new Set<string>();
  const arrange = (rest: string, made: string) => {
    if (!rest) out.add(made);
    for (const c of new Set(rest)) arrange(rest.replace(c, ""), made + c);
  };
  for (const set of ["TD", "TDG", "TDGG", "TDD", "TDDG", "TDDGG"]) arrange(set, "");
  return [...out]
    .filter((o) => {
      const second = o.indexOf("D", o.indexOf("D") + 1);
      if (second < 0) return true;
      return second !== o.length - 1 && o.slice(o.indexOf("D"), second).includes("G");
    })
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
})();

describe("F18: every order of the merges and the guide refresh ends with no conflict", {
  timeout: 180_000,
}, () => {
  it("the table holds every order: G before, between and after the merges, and twice", () => {
    expect(ORDERS).toHaveLength(28);
    for (const o of ["GDT", "DGT", "DTG", "GTD", "TGD", "TDG", "DGTG", "DGDT", "GGDT", "TDGG"])
      expect(ORDERS).toContain(o);
  });

  it.each(ORDERS)(
    "%s: every pull request merges with no conflict, and main ends with the tester's docs/testing.md",
    async (order) => {
      const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
      await w.approve();
      const { task, pr } = await w.testsTaskDone();
      const open = () => w.github.listPullRequests(REPO, { state: "open" });
      const merge = async (n: number, at: string) => {
        const pressed = await w.press(n);
        expect(pressed.sentence, `${at}: Merge on #${n}`).not.toMatch(/conflict/);
        expect((await w.row(n))?.merge?.sentence ?? "", `${at}: #${n}'s row`).not.toMatch(
          /conflict/,
        );
        expect((await w.github.getPullRequest(REPO, n)).merged, `${at}: #${n} merged`).toBe(true);
      };
      for (let i = 0; i < order.length; i += 1) {
        const at = `${order.slice(0, i + 1)} of ${order}`;
        const step = order[i];
        if (step === "D") {
          for (const p of await open()) if (p.number !== pr.number) await merge(p.number, at);
        } else if (step === "T") await merge(pr.number, at);
        else await w.guideFactOnMainThenSessionEnd();
        // No pull request is left in conflict with main after any step.
        for (const p of await open())
          expect(
            (await w.github.getPullRequest(REPO, p.number)).mergeable,
            `${at}: #${p.number} (${p.head.ref}) merges with main`,
          ).toBe(true);
      }
      // What is still open (a docs pull request the person has not merged yet) merges too.
      for (const p of await open()) await merge(p.number, `${order}, then the rest`);
      expect(await open()).toEqual([]);
      expect(await w.rt.store.mergeRecord.forTask(task.id)).toMatchObject({ state: "merged" });
      expect(
        await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null),
      ).toBe(TESTER_TESTING);
    },
  );
});
