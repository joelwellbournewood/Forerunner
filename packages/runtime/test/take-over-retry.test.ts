import type { ProjectRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { retryTakeOverDocs } from "../src/daemon/take-over-retry.ts";
import type { DocsScaffoldOutcome } from "../src/loop/ports.ts";
import type { RepositoryOverview } from "../src/sources/repository-use.ts";

/**
 * w8-shared-repo (W8a-left-12, W8a-left-23): the take-over's Try again, by what stopped it, never
 * tells the person to close or delete work that may be another person's or Forerunner's, and
 * opens the plan's own docs pull request when the take-over came with a plan.
 */
const project = {
  id: "01a1a000-0000-7000-8000-00000000d8a4",
  name: "Kite flyers",
  repos: ["o/kite"],
  settings: { took_over: { projects: ["x"], name: "Kite club", at: "2026-11-29T10:00:00.000Z" } },
} as unknown as ProjectRow;
const line: RepositoryOverview = {
  kind: "elsewhere",
  text: "Took over o/kite ...",
  canTakeOver: false,
  takeOverLine: null,
  details: null,
  outcome: "took_over_no_pull_request",
};
const deps = (out: Partial<DocsScaffoldOutcome>, retryIntake?: () => Promise<unknown>) => ({
  overviewOf: async () => line,
  scaffold: async () =>
    ({ location: "repo", prUrl: null, created: [], existing: [], ...out }) as DocsScaffoldOutcome,
  locatorOf: () => "o/kite",
  ...(retryIntake ? { retryIntake: retryIntake as never } : {}),
});

describe("w8-shared-repo, wave 8: Try again's words (W8a-left-12) and the plan's docs pull request (W8a-left-23)", () => {
  it("blocked and branches: the pull request or branch is not this project's; ask whoever opened it; never close or delete", async () => {
    const blocked = await retryTakeOverDocs(deps({ stopped: "pull_request_open" }), project);
    expect(blocked.sentence).toBe(
      "The docs pull request still could not be opened: the docs pull request open on its branch on o/kite is not this project's. Ask whoever opened it, then try again.",
    );
    const branches = await retryTakeOverDocs(deps({ stopped: "branches_taken" }), project);
    expect(branches.sentence).toBe(
      "The docs pull request still could not be opened: every branch it can use on o/kite holds docs that are not this project's. Ask whoever opened them, then try again.",
    );
    for (const s of [blocked.sentence, branches.sentence]) expect(s).not.toMatch(/close|delete/i);
  });

  it("a take-over with a plan: Try again opens the plan's own docs pull request and runs no scaffold; GitHub refusing it is said as a refusal", async () => {
    let scaffolded = 0;
    const withPlan = {
      ...deps({}, async () => ({ prUrl: "https://github.com/o/kite/pull/7" })),
      scaffold: async () => {
        scaffolded++;
        return { location: "repo", prUrl: null, created: [], existing: [] } as DocsScaffoldOutcome;
      },
    };
    expect(await retryTakeOverDocs(withPlan, project)).toEqual({
      state: "opened",
      sentence: "Opened #7: once you merge it, GitHub names this project.",
      prUrl: "https://github.com/o/kite/pull/7",
    });
    expect(scaffolded).toBe(0);
    const refusedPlan = deps({}, async () => ({ error: "git push failed: denied" }));
    expect((await retryTakeOverDocs(refusedPlan, project)).sentence).toBe(
      "The docs pull request still could not be opened: check that the saved GitHub token can push to o/kite, then try again.",
    );
  });
});
