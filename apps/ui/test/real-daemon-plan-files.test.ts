// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { intakeCardOf } from "../src/lib/intake-card.ts";
import { actionsFor } from "../src/lib/task-actions.ts";
import { needsYouCards } from "../src/pages/project/SummaryTab.tsx";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * U-110 (X-6, the plan check before Approve): a plan can give a task a check that names a file
 * only another task of the plan writes. Each task starts from the default branch, so while the
 * other task's pull request is not merged the file is not there, and the review sends the task
 * back on every run (with the stand-ins, the sitemap and the README of a three-page site were
 * each sent back four times and ended needing the person, CI 47653778539). The planner stand-in
 * plans that site again with those checks (FORERUNNER_BENCH_PLAN=sibling-files: "sitemap.xml
 * exists and names index.html", "README.md explains how to open index.html in a browser", both
 * waiting on nothing), through the UI's client against the real daemon and the stand-in GitHub.
 * Review of U-110: pages that name each other (FORERUNNER_BENCH_PLAN=sibling-loop: the home page
 * links the about and contact pages, each of which links the home page) cannot all wait; where a
 * wait would make a loop, the check says which task the file comes from, so the stand-in critic,
 * as the live one ("unless the brief leaves it to another task"), does not send it back for it.
 */

const BRIEF =
  "A small static site for the team: a home page, an about page and a contact page; plain HTML and CSS; no build step";
const HOME = "Create the home page in index.html";
const SITEMAP = "List the pages in sitemap.xml";
const README = "Write the README: what the site holds and how to open it";
const ABOUT = "Write the about page in about.html";
const CONTACT = "Write the contact page in contact.html";
const STYLE = "Style the site in styles.css";

async function siteWorld(initialFiles: Record<string, string>, plan = "sibling-files") {
  const work = mkdtempSync(join(tmpdir(), "fr-ui-real-planfiles-"));
  const clock = new SystemClock();
  const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
  host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
  await host.createRepo({
    owner: "alice",
    name: "site",
    private: true,
    defaultBranch: "main",
    initialFiles,
  });
  const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const home = join(work, "home");
  mkdirSync(home, { recursive: true });
  const homeEnv = { FORERUNNER_HOME: home };
  const vault = new MemoryVault();
  await vault.set(SECRET_NAMES.github, token);
  const composed = await composeWithRolePlayer(
    { FORERUNNER_BENCH_PLAN: plan },
    {
      env: homeEnv,
      dirs: appDirs({ env: homeEnv }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
      vault,
      tryIt: false,
      githostWatch: { enabled: true, pollMs: 86_400_000 },
      config: {
        version: 1,
        profile: "default",
        timezone: "Europe/Zurich",
        githubApiBase: host.baseUrl,
        anthropicApiBase: "http://an.test",
        repos: [],
        credentials: { github: true, anthropic: false, anthropicSubscription: false },
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      },
    },
  );
  return { host, work, ...composed };
}

/** The plan card's tasks with what each waits for, by title, as the Inbox's card shows them. */
async function planCardAfter(w: Awaited<ReturnType<typeof siteWorld>>, projectId: string) {
  const me = await w.client.me();
  const card = (await w.client.inbox(me.id)).requests.find(
    (r) => r.projectId === projectId && r.status === "open",
  );
  if (!card) throw new Error("no plan card");
  // What the Inbox's plan card shows after each task ("· after ..."), from its own reader.
  const shown = intakeCardOf(card.changeCard);
  const tasks = [
    ...(shown?.milestones.flatMap((m) => m.tasks) ?? []),
    ...(shown?.looseTasks ?? []),
  ];
  const titleOf = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const after = Object.fromEntries(tasks.map((t) => [t.title, t.dependsOn.map(titleOf)]));
  return { card, after };
}

/**
 * Start sessions until no task is ready (each Start runs what is ready; a task that waits runs
 * at a later Start), then expect every task accepted on its first run: one work run and one
 * review each, never sent back.
 */
async function runEveryTaskOnce(w: Awaited<ReturnType<typeof siteWorld>>, projectId: string) {
  const { rt, client } = w;
  const states = async () =>
    (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");
  const settled = async () =>
    (await client.sessions({ projectId })).every((s) => s.status !== "running");
  for (let round = 0; round < 4; round++) {
    await eventually(settled, "the sessions to end", states, 120_000);
    await settleSessions(rt);
    const open = (await client.tasks(projectId)).filter((t) => t.status === "ready");
    if (!open.length) break;
    const agentId = (await client.agents())[0]?.id ?? "";
    // A Start refused ("Nothing can run: ... needs your answer") ends the rounds: the checks
    // below then say which task was sent back.
    const refused = await client.startSession({ agentId, projectId }).then(
      () => null,
      (e: unknown) => e,
    );
    if (refused) break;
    await eventually(
      async () =>
        (await client.sessions({ projectId })).some((s) => s.status === "running") ||
        (await settled()),
      "the Start to run",
      states,
      10_000,
    );
  }
  for (const t of await client.tasks(projectId)) {
    const detail = await client.task(t.id);
    expect(detail.task.status, `${t.title}: ${await states()}`).toBe("done");
    expect(
      detail.runs.map((r) => r.kind),
      `${t.title}: ${JSON.stringify(detail.runs.map((r) => [r.kind, r.specialist]))}`,
    ).toEqual(["review", "work"]);
  }
}

describe("U-110: the plan check before Approve (X-6)", () => {
  it("a task whose check names a file only another task of the plan writes, not on the default branch, waits for that task on the plan card; after Approve and start every task is accepted on its first run", async () => {
    const w = await siteWorld({ LICENSE: "MIT\n" });
    const { rt, client } = w;
    try {
      const project = await client.createProject({
        name: "Team site",
        goal: "A small site",
        repos: ["alice/site"],
        brief: BRIEF,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const { card, after } = await planCardAfter(w, project.id);
      expect(after[SITEMAP], JSON.stringify(after)).toEqual([HOME]);
      expect(after[README], JSON.stringify(after)).toEqual([HOME]);
      // The rest as planned: the styles waited on the home page already; the pages on nothing.
      expect(after[STYLE]).toEqual([HOME]);
      expect(after[HOME]).toEqual([]);
      expect(after[ABOUT]).toEqual([]);
      expect(after[CONTACT]).toEqual([]);
      // The join with U-111 (merge/step3-sg): the plan the check changed is shown once, by the
      // banner's Open the plan (the intake route names this card); Needs you leaves it out.
      const me = await client.me();
      const plan = await client.intakeStatus(project.id);
      expect(plan.requestId).toBe(card.id);
      expect(
        needsYouCards((await client.inbox(me.id)).requests, project.id, plan.requestId),
      ).toEqual([]);

      // Every worker's model call waits here, so no task is done while the rows are read.
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const stream = w.provider.stream.bind(w.provider);
      w.provider.stream = (req) =>
        detectRole(req).role === "specialist"
          ? (async function* () {
              await held;
              yield* stream(req);
            })()
          : stream(req);
      try {
        await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
        // A task that waits for the task writing its file says so on its row, with no Answer
        // (there is nothing to answer).
        const rows = await client.tasks(project.id);
        for (const title of [SITEMAP, README]) {
          const row = rows.find((t) => t.title === title);
          expect(row?.display?.key, `${title}: ${JSON.stringify(row?.display)}`).toBe("waiting");
          expect(row?.display?.label).toBe(`Waiting for "${HOME}"`);
          expect(row?.display?.detail).toBe("It runs once that is done.");
          expect(actionsFor(row?.display?.key ?? "ready", row)).toEqual([
            "pause",
            "edit",
            "dependencies",
            "cancel",
          ]);
        }
        // Nothing waits for an answer: no card of the project is open.
        expect(needsYouCards((await client.inbox(me.id)).requests, project.id, null)).toEqual([]);
        // The Overview's Next shows three lines (what runs, then what can run, then what waits),
        // so while the home page and the other two pages can run, the waiting tasks are in its
        // "and 3 more". Once the home page's run has begun, the person pauses the about and
        // contact pages and the styles (which waits for the home page too): the sitemap and the
        // README are then in Next's lines, and Next words their wait as their rows do.
        const rowOf = async (title: string) =>
          (await client.tasks(project.id)).find((t) => t.title === title);
        await eventually(
          async () => ["claimed", "in_progress"].includes((await rowOf(HOME))?.status ?? ""),
          "the home page's run to begin",
          async () =>
            JSON.stringify((await client.tasks(project.id)).map((t) => [t.title, t.status])),
          60_000,
        );
        const act = async (title: string, action: "pause" | "resume") => {
          const row = await rowOf(title);
          await client.taskAction(row?.id ?? "", { version: row?.version ?? 0, action });
        };
        for (const title of [ABOUT, CONTACT, STYLE]) await act(title, "pause");
        const { next } = await client.projectSummary(project.id);
        expect(next?.slice(1), JSON.stringify(next)).toEqual([
          `"${SITEMAP}": Waiting for "${HOME}"`,
          `"${README}": Waiting for "${HOME}"`,
          "and 3 more",
        ]);
        for (const title of [ABOUT, CONTACT, STYLE]) await act(title, "resume");
      } finally {
        release();
      }
      await runEveryTaskOnce(w, project.id);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);

  it("a file already on the default branch adds no wait: the plan card shows the plan as drafted", async () => {
    const w = await siteWorld({ "index.html": "<!doctype html><title>Team</title>\n" });
    const { rt, client } = w;
    try {
      const project = await client.createProject({
        name: "Team site",
        goal: "A small site",
        repos: ["alice/site"],
        brief: BRIEF,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      const shown = intakeCardOf(card.changeCard);
      const tasks = [
        ...(shown?.milestones.flatMap((m) => m.tasks) ?? []),
        ...(shown?.looseTasks ?? []),
      ];
      expect(tasks.find((t) => t.title === SITEMAP)?.dependsOn).toEqual([]);
      expect(tasks.find((t) => t.title === README)?.dependsOn).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 120_000);
  it("where a wait would make a loop (the home page links the about and contact pages, each of which links the home page), the home page waits and the other two pages' checks say index.html comes from the home page's task; after Approve and start every task is accepted on its first run", async () => {
    const w = await siteWorld({ LICENSE: "MIT\n" }, "sibling-loop");
    const { rt, client } = w;
    try {
      const project = await client.createProject({
        name: "Team site",
        goal: "A small site",
        repos: ["alice/site"],
        brief: BRIEF,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const { card, after } = await planCardAfter(w, project.id);
      // The home page waits for the two pages its check names; they cannot also wait for it.
      expect(after[HOME], JSON.stringify(after)).toEqual([ABOUT, CONTACT]);
      expect(after[ABOUT], JSON.stringify(after)).toEqual([]);
      expect(after[CONTACT], JSON.stringify(after)).toEqual([]);

      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      await runEveryTaskOnce(w, project.id);
      // The changed checks, as the task drawer lists them.
      const byTitle = new Map((await client.tasks(project.id)).map((t) => [t.title, t.id]));
      const criteriaOf = async (title: string) =>
        (await client.task(byTitle.get(title) ?? "")).task.acceptanceCriteria;
      const note = `(index.html comes from the task "${HOME}" and may not be there yet)`;
      expect(await criteriaOf(ABOUT)).toEqual([
        "about.html exists and is valid HTML5",
        `about.html links index.html ${note}`,
      ]);
      expect(await criteriaOf(CONTACT)).toEqual([
        "contact.html exists and is valid HTML5",
        `contact.html links index.html ${note}`,
      ]);
      expect(await criteriaOf(HOME)).toEqual([
        "index.html exists and is valid HTML5",
        "index.html links about.html and contact.html",
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});
