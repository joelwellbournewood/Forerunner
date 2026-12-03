import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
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
    // w8i-words-nc (W8g-jt2-guide-only): several holders are named when the reason quotes each
    // (with none quoted and none matching the brief, the block's holders are not all named).
    expect(
      nothingNewSentence(
        {
          tasks: [],
          announced: [
            announced("ada", "Home page"),
            announced("ada", "Menu"),
            announced("carol", "About"),
          ],
        },
        '"Home page", "Menu" and "About"',
      ),
    ).toBe(
      "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner and carol's Forerunner.",
    );
    expect(nothingNewSentence({ tasks: [], merged: [merged("Home page")] })).toBe(
      "Nothing new to plan: everything this brief asks for is already merged on GitHub.",
    );
    expect(
      nothingNewSentence(
        {
          tasks,
          announced: [announced("ada", "Menu")],
          merged: [merged("Home page")],
        },
        '"Write the home page", "Menu" and "Home page"',
      ),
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

/**
 * w8g-journey-tail, wave 8 (W8f-left-40, never cut; the session lead's decision (e) of
 * 2026-12-01: NOTHING_NEW_RULE is "Kept for solo projects too, on condition that a partly new
 * brief still plans its new part"): a brief the block holds only in part plans the part it does
 * not hold, on a solo project's own tasks (here) and on a together project's announced work
 * (apps/ui/test/two-installs.test.ts, the same key); the rule's text exact. W8f-left-41: the
 * nothing-new sentence names only whose work holds the brief, read from the block's lines the
 * planner's reason quotes (before: every holder the block quoted, "already in your tasks,
 * announced by ada's Forerunner or merged on GitHub." on Bob's page when only Ada's line held it).
 */
describe("w8g-journey-tail, wave 8: a partly held brief plans its new part; nothing new names only whose work holds it (W8f-left-40, W8f-left-41)", () => {
  /** The stand-in's site of three pages (testenv/src/bench/plans.ts `pagesTasks`). */
  const BRIEF =
    "A small static site for the team: a home page, an about page and a contact page; plain HTML and CSS; no build step";
  const SITE = [
    "Create the home page in index.html",
    "Style the site in styles.css",
    "Write the about page in about.html",
    "Write the contact page in contact.html",
    "List the pages in sitemap.xml",
    "Write the README: what the site holds and how to open it",
  ];

  it("NOTHING_NEW_RULE is the model-facing text, exact: an empty plan quotes what holds the brief, and a brief held in part plans the rest", () => {
    expect(NOTHING_NEW_RULE).toBe(
      'If the block already holds everything the brief asks for, reply with a plan with no task ("milestones": [], "tasks": []) and quote in plan.reason the titles from the block that hold it: the person is then told there is nothing new to plan. If the block holds only part of the brief, plan the part it does not hold.',
    );
  });

  it("the sentence names only the holders whose lines the planner's reason quotes; with none quoted, no holder that holds nothing of the brief (w8i-words-nc)", () => {
    const block = {
      tasks: [{ title: "Write the home page", status: "done" }],
      announced: [
        announced("ada", "Menu"),
        announced("carol", "About page"),
        { ...announced("bob", "News page"), yours: true },
      ],
      merged: [merged("Contact page")],
    };
    const lead = "Nothing new to plan: everything this brief asks for is already";
    // Only Ada's line holds it: Bob's page names Ada, not his own tasks or GitHub.
    expect(nothingNewSentence(block, 'Everything is in the block: "Menu" (announced).')).toBe(
      `${lead} announced by ada's Forerunner.`,
    );
    expect(
      nothingNewSentence(block, "The block holds “write the home page” and “Contact page”."),
    ).toBe(`${lead} in your tasks or merged on GitHub.`);
    expect(nothingNewSentence(block, "'About page' covers it.")).toBe(
      `${lead} announced by carol's Forerunner.`,
    );
    // A line of the person's own login is their other computer, never "bob's Forerunner".
    expect(nothingNewSentence(block, 'Held by "News page".')).toBe(
      `${lead} announced by your other computer.`,
    );
    expect(nothingNewSentence(block, '"Menu", "About page" and "News page" hold it.')).toBe(
      `${lead} announced by ada's Forerunner, carol's Forerunner and your other computer.`,
    );
    // A title only inside a longer quote, or no quote at all, names no line. w8i-words-nc
    // (W8g-jt2-guide-only): then no holder is named rather than every one (before: "in your
    // tasks, announced by ada's Forerunner, carol's Forerunner and your other computer or merged
    // on GitHub.", which named four holders of which at most one held the brief).
    const none = `${lead} in the project.`;
    expect(nothingNewSentence(block, 'The "Menu page" is held.')).toBe(none);
    expect(nothingNewSentence(block, "everything is already there")).toBe(none);
    expect(nothingNewSentence(block)).toBe(none);
    expect(nothingNewSentence({ tasks: [], announced: [], merged: [] }, '"Menu"')).toBeNull();
  });

  /**
   * w8i-words-nc, wave 8 (W8g-jt2-guide-only, never cut): docs/user-guide.md says "The sentence
   * names only whose work holds the brief", but a reason that quotes no title fell back to every
   * holder the block named. Now the titles that match the brief name their holders; with none,
   * the block's one holder, or no name when it named several.
   */
  it("w8i-words-nc: with no title quoted, the holders whose titles match the brief; else the one holder, else no name", () => {
    const block = {
      tasks: [{ title: "Write the home page", status: "done" }],
      announced: [
        announced("ada", "Menu"),
        announced("carol", "About page"),
        { ...announced("bob", "News page"), yours: true },
      ],
      merged: [merged("Contact page")],
    };
    const lead = "Nothing new to plan: everything this brief asks for is already";
    const plain = "The block holds everything the brief asks for.";
    // The brief names the about page: Carol's line holds it, only hers is named.
    expect(nothingNewSentence(block, plain, "An about page")).toBe(
      `${lead} announced by carol's Forerunner.`,
    );
    // Every word of the title in the brief (case, quotes and small words aside).
    expect(nothingNewSentence(block, plain, "Write THE Home Page, and the “menu”")).toBe(
      `${lead} in your tasks or announced by ada's Forerunner.`,
    );
    expect(nothingNewSentence(block, null, "The contact page of the site")).toBe(
      `${lead} merged on GitHub.`,
    );
    // Every word of the brief in the title.
    expect(nothingNewSentence(block, plain, "news")).toBe(
      `${lead} announced by your other computer.`,
    );
    // A brief no title matches, on a block of several holders: no name.
    expect(nothingNewSentence(block, plain, "A pricing table")).toBe(`${lead} in the project.`);
    // A quote in the reason still wins over the brief's words.
    expect(nothingNewSentence(block, '"Menu" holds it.', "An about page")).toBe(
      `${lead} announced by ada's Forerunner.`,
    );
    // The block's only holder holds it, whatever the brief says.
    expect(
      nothingNewSentence(
        { tasks: [], announced: [announced("ada", "Menu"), announced("ada", "Footer")] },
        plain,
        "A pricing table",
      ),
    ).toBe(`${lead} announced by ada's Forerunner.`);
    expect(
      nothingNewSentence({ tasks: [{ title: "Write the FAQ", status: "ready" }] }, plain, "Help"),
    ).toBe(`${lead} in your tasks.`);
  });

  describe("composed with the stand-in model (testenv/src/bench), on one home", () => {
    let rt: RuntimeApp;
    let home = "";
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const compose = async () => {
      const log = new ModelCallLog({ file: join(home, "model-calls.jsonl") });
      return composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: createRolePlayer(benchOptionsFromEnv({ FORERUNNER_BENCH_DELAY_MS: "0" }, log)),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
    };
    beforeAll(async () => {
      home = mkdtempSync(join(tmpdir(), "fr-intake-partly-new-"));
      rt = await compose();
    }, 120_000);
    afterAll(async () => {
      await settleSessions(rt).catch(() => undefined);
      await rt?.close();
      removeHomes([home]);
    });
    const siteWithTasks = async (name: string) => {
      const project = await rt.store.project.insert({
        name,
        goal: "A small site for the team",
        stage: "build",
        repos: [],
        settings: {},
        summary_cache: {},
        author_human: rt.human.id,
      } as never);
      for (const title of SITE)
        await rt.store.task.insert({
          project_id: project.id,
          title,
          outcome: `${title} is done`,
          status: "done",
          author_human: rt.human.id,
        } as never);
      return project;
    };

    it("a solo project whose own tasks hold part of the brief: the plan holds only the new part's task, its card is filed, the status waits for the answer, and no 'Nothing new to plan'", async () => {
      const project = await siteWithTasks("Team site");
      const out = await rt.intake.propose(project.id, { brief: `${BRIEF}; a guide for members` });
      if (!out.pending) throw new Error(`nothing new: ${out.nothingNew}`);
      expect(out.summary.tasks).toBe(1);
      const card = await rt.store.humanRequest.mustGet(out.requestId);
      const proposal = (card.change_card as unknown as { proposal: { plan: PlanJson } }).proposal;
      expect(planTitles(proposal.plan)).toEqual(["Write the guide for members"]);
      const status = await rt.intake.status(project.id);
      expect(status.state).toBe("pending");
      expect(status.note ?? null).toBeNull();
      expect(JSON.stringify(status)).not.toContain("Nothing new to plan");
    });

    it("a solo project whose own tasks hold all of the brief: nothing new to plan, naming its tasks only, and the same after a restart", async () => {
      const project = await siteWithTasks("Club site");
      const out = await rt.intake.propose(project.id, { brief: BRIEF });
      const sentence =
        "Nothing new to plan: everything this brief asks for is already in your tasks.";
      expect(out).toEqual({
        pending: false,
        projectId: project.id,
        nothingNew: sentence,
        costUsdMicro: expect.any(Number),
      });
      await settleSessions(rt);
      await rt.close();
      rt = await compose();
      expect(await rt.intake.status(project.id)).toMatchObject({
        state: "nothing_new",
        note: sentence,
      });
    });
  });
});

interface PlanJson {
  milestones: { tasks: { title: string }[] }[];
  tasks: { title: string }[];
}

/** Every task title of a plan as the card stores it, in order. */
function planTitles(plan: PlanJson): string[] {
  return [...plan.milestones.flatMap((m) => m.tasks), ...plan.tasks].map((t) => t.title);
}
