import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planBlock } from "../src/conversation/project-facts.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { planningGist } from "../src/daemon/session-list.ts";
import type { AnnouncedWork, MergedWork } from "../src/loop/status-read.ts";
import { NOTHING_NEW_RULE, nothingNewSentence } from "../src/session/intake.ts";
import { removeHomes, ScriptedProvider, type ScriptReply, settleSessions } from "./helpers.ts";

const REGISTRY = join(process.cwd(), "evals", "registry");

/** An announced line of another Forerunner, as the status issue's reader gives it. */
const announced = (login: string, title: string): AnnouncedWork => ({
  login,
  kind: "waiting",
  title,
  files: [],
  seenAt: "2026-03-05T07:00:00Z",
  until: null,
  flagged: false,
});
const merged = (title: string): MergedWork => ({
  number: 3,
  title,
  files: [],
  mergedAt: "2026-03-04T07:00:00Z",
  login: "ada",
  flagged: false,
});

/** A plan with no task at all: what the planner answers when the block holds all of the brief. */
const EMPTY_PLAN = JSON.stringify({
  plan: { reason: "everything is already there", milestones: [], tasks: [] },
  firstSession: { summary: "nothing new", items: [] },
});

/**
 * w8f-journey, wave 8 (W8e-left-42): a plan with no task because the plan-only form's block
 * already holds all of the brief says there is nothing new to plan, and whose work holds it; a
 * plan missing its tasks for another reason keeps its sentence. Before, both read "Claude's plan
 * was missing its tasks." (or its first steps), and the project page said "Planning failed".
 */
describe("w8f-journey, wave 8: nothing new to plan (W8e-left-42)", () => {
  it("the sentence names whose work holds the brief, in the person's words, and nothing when the block was empty", () => {
    const tasks = [{ title: "Write the home page", status: "done" }];
    expect(nothingNewSentence({ tasks })).toBe(
      "Nothing new to plan: everything this brief asks for is already in your tasks.",
    );
    expect(nothingNewSentence({ tasks: [], announced: [announced("ada", "Home page")] })).toBe(
      "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner.",
    );
    expect(
      nothingNewSentence({
        tasks: [],
        announced: [
          announced("ada", "Home page"),
          announced("ada", "Menu"),
          announced("carol", "About"),
        ],
      }),
    ).toBe(
      "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner and carol's Forerunner.",
    );
    expect(nothingNewSentence({ tasks: [], merged: [merged("Home page")] })).toBe(
      "Nothing new to plan: everything this brief asks for is already merged on GitHub.",
    );
    expect(
      nothingNewSentence({
        tasks,
        announced: [announced("ada", "Menu")],
        merged: [merged("Home page")],
      }),
    ).toBe(
      "Nothing new to plan: everything this brief asks for is already in your tasks, announced by ada's Forerunner or merged on GitHub.",
    );
    expect(nothingNewSentence({ tasks: [], announced: [], merged: [] })).toBeNull();
  });

  it("chat is told it in the plan block (model-facing, exact), and the Sessions list's planning row says it", () => {
    const note =
      "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner.";
    expect(planBlock({ state: "nothing_new", error: null, note })).toBe(
      `# Plan from the brief\n${note}`,
    );
    expect(planningGist({ state: "nothing_new", nothingNew: note })).toBe(note);
  });

  describe("composed, the planner scripted", () => {
    let rt: RuntimeApp;
    let home = "";
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const replies: ScriptReply[] = [];
    const provider = new ScriptedProvider(replies, clock);
    beforeAll(async () => {
      home = mkdtempSync(join(tmpdir(), "fr-intake-nothing-new-"));
      rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: "sqlite::memory:",
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
    }, 120_000);
    afterAll(async () => {
      await settleSessions(rt).catch(() => undefined);
      await rt?.close();
      removeHomes([home]);
    });

    it("a project with tasks: an empty plan is nothing new to plan, from one call (never asked again), with no card; the planner was told the rule", async () => {
      const project = await rt.store.project.insert({
        name: "Site",
        goal: "A site",
        stage: "build",
        repos: [],
        settings: {},
        summary_cache: {},
        author_human: rt.human.id,
      } as never);
      await rt.store.task.insert({
        project_id: project.id,
        title: "Write the home page",
        outcome: "index.html exists",
        status: "done",
        author_human: rt.human.id,
      } as never);
      const callsBefore = provider.calls.length;
      replies.push({ text: EMPTY_PLAN });
      const out = await rt.intake.propose(project.id, { brief: "The home page." });
      expect(out).toEqual({
        pending: false,
        projectId: project.id,
        nothingNew: "Nothing new to plan: everything this brief asks for is already in your tasks.",
        costUsdMicro: expect.any(Number),
      });
      expect(provider.calls.length - callsBefore).toBe(1);
      const user = String(provider.calls.at(-1)?.messages[0]?.content ?? "");
      expect(user).toContain(
        `Plan only work that is not already in the project.\n${NOTHING_NEW_RULE}\n`,
      );
      const cards = await rt.store.humanRequest.list({ project_id: project.id } as never);
      expect(cards).toEqual([]);
      expect(await rt.intake.status(project.id)).toMatchObject({
        state: "nothing_new",
        note: "Nothing new to plan: everything this brief asks for is already in your tasks.",
        error: null,
      });
    });

    it("a new project (no tasks, not worked on together): a plan missing its tasks keeps its sentence, asked once more, and planning failed", async () => {
      const project = await rt.store.project.insert({
        name: "Fresh",
        goal: "A fresh thing",
        stage: "build",
        repos: [],
        settings: {},
        summary_cache: {},
        author_human: rt.human.id,
      } as never);
      const callsBefore = provider.calls.length;
      replies.push({ text: EMPTY_PLAN }, { text: EMPTY_PLAN });
      const failed = await rt.intake.propose(project.id, { brief: "A thing." }).catch((e) => e);
      expect(failed).toMatchObject({ code: "validation" });
      expect((failed as { details: { words: string } }).details.words).toMatch(
        /^Claude's plan was missing its (tasks|first steps)\.$/,
      );
      // The other form is never asked about nothing new: it gets the one retry as before.
      expect(provider.calls.length - callsBefore).toBe(2);
      const user = String(provider.calls.at(-1)?.messages[0]?.content ?? "");
      expect(user).not.toContain(NOTHING_NEW_RULE);
    });
  });
});
