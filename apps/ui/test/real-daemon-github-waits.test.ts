// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, ForerunnerError, join, run } from "@forerunner/platform";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import {
  PR_KEPT_GONE_REASON,
  PR_WAITS_REASON,
  prWaitsNext,
  prWaitsResultLine,
} from "@forerunner/runtime/session/github-wait";
import { isIntakeSession } from "@forerunner/runtime/session/recovery";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { PUSH_HELD_FILE } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { ApiError, type DaemonClient, describeError } from "../src/api/client.ts";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { planSentence } from "../src/pages/project/StartSessionDialog.tsx";
import {
  composeWithRolePlayer,
  eventually,
  pairBeforeTheRule,
  youPressMerge,
} from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md). The screen
 * tests run against `fake-daemon.ts`, which answered routes the daemon never had (the
 * next-session queue, the docs, the import) and a session from `POST /sessions` where the daemon
 * answers the scheduler's outcome; the screens passed their tests and failed in the app
 * (U-003 to U-006). Here the whole runtime is composed as `fr daemon` composes it, the client
 * the screens use calls it through `app.request`, and every answer is parsed with the UI's
 * schemas: a route the daemon lacks or an answer of another shape fails this file.
 *
 * Here: work that waits for GitHub (kept work, waiting pull requests, Mark
 * done, the Done line, the Last result, the header's count).
 */

describe("the UI client against the real daemon: a task that waits for unmerged work builds on it (C-49, ADR 0106)", () => {
  // Live (2026-11-02, forerunner-sandbox): the tester of a two-task plan branched from main
  // while the coder's pull request was still open, found nothing to check and failed. Here a
  // session on the stand-in model runs both tasks of a repository project on a local host.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let criticCalls: ModelRequest[] = [];
  let bare = "";
  const host = new MemoryGitHost("alice");
  const repo = { owner: "o", name: "chain" };

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-chain-"));
    bare = join(home, "chain.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# chain\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ ...repo, private: true, cloneUrl: bare });
    ({ rt, client, criticCalls } = await composeWithRolePlayer(
      {},
      { gitHost: host, tryIt: false },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("B starts from A's open pull request; B's PR targets main and names A's; B's files and review are its own", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({
      name: "Chain",
      goal: "Notes and their summary",
      repos: ["o/chain"],
    });
    const a = await client.createTask(project.id, {
      title: "Write the notes in notes.md",
      outcome: "notes.md holds the meeting notes",
      riskTier: 1,
      specialist: "coder",
    });
    const b = await client.createTask(project.id, {
      title: "Write the summary in summary.md",
      outcome: "summary.md sums up the meeting in three lines",
      riskTier: 1,
      specialist: "coder",
      dependsOn: [a.id],
    });
    const statuses = async () =>
      (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, await statuses()).not.toBe("");
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end",
      statuses,
      60_000,
    );
    expect(await statuses()).toBe(
      "Write the notes in notes.md=done, Write the summary in summary.md=done",
    );
    const taskA = await rt.store.task.mustGet(a.id);
    const taskB = await rt.store.task.mustGet(b.id);
    // B's branch holds A's file, which is not on main yet (level 2 merges nothing).
    const onBranch = await run([
      "git",
      "--git-dir",
      bare,
      "ls-tree",
      "-r",
      "--name-only",
      taskB.branch ?? "",
    ]);
    expect(onBranch.stdout.split(/\r?\n/)).toEqual(
      expect.arrayContaining(["notes.md", "summary.md"]),
    );
    const onMain = await run(["git", "--git-dir", bare, "ls-tree", "-r", "--name-only", "main"]);
    expect(onMain.stdout).not.toContain("notes.md");
    // B's pull request targets main and says it carries A's unmerged work, and how to merge
    // them (ADR 0111): never "Merge in any order".
    const open = await host.listPullRequests(repo, { state: "open" });
    const prA = open.find((p) => p.head.ref === taskA.branch);
    const prB = open.find((p) => p.head.ref === taskB.branch);
    expect(prB?.base.ref).toBe("main");
    expect(prB?.body).toContain(
      `Builds on #${prA?.number} (not merged yet): this pull request includes its changes. Merge #${prA?.number} first, or use Merge in Forerunner, which merges them in order.`,
    );
    expect(prB?.body).not.toMatch(/any order/i);
    // The Overview lists both as waiting for the person.
    const waiting = await client.projectPullRequests(project.id);
    expect(waiting.waiting.filter((w) => w.kind === "task").map((w) => w.number)).toEqual([
      prA?.number,
      prB?.number,
    ]);
    // The drawer's files for B are B's alone, and so is the diff the critic reviewed.
    const drawer = await client.task(b.id);
    expect(drawer.runs.filter((r) => r.kind === "work").flatMap((r) => r.files)).toEqual([
      "summary.md",
    ]);
    const reviewOfB = criticCalls
      .map((c) => JSON.stringify(c.messages))
      .filter((m) => m.includes("Write the summary in summary.md"));
    expect(reviewOfB.length).toBeGreaterThan(0);
    for (const m of reviewOfB) {
      expect(m).toContain("diff --git a/summary.md");
      expect(m).not.toContain("diff --git a/notes.md");
    }

    // w8-status-write (ADR 0122): no status pull request; the session's status is in the app,
    // where the Docs tab reads it, and on GitHub this install's comment on the project's pinned
    // status issue. The Docs row and Settings' switch say where it is.
    expect(open.some((p) => p.head.ref === "fr/status")).toBe(false);
    expect(waiting.waiting.some((w) => w.branch === "fr/status")).toBe(false);
    await rt.statusBoard.settled();
    const issues = await host.listIssues(repo, { state: "all" });
    expect(issues.map((i) => [i.title, i.state])).toEqual([
      [`Forerunner status: ${project.name}`, "open"],
    ]);
    const issueNumber = issues[0]?.number ?? 0;
    const status = (await client.docs(project.id)).find((d) => d.path === "docs/status.md");
    expect(status).toMatchObject({
      exists: true,
      note: `In the app; also on GitHub: issue #${issueNumber}`,
      // w8i-carried-minor (W8e-left-78 b): the issue opens on GitHub from the row (the
      // repository's page on the configured host, github.com here).
      issue: { number: issueNumber, url: `https://github.com/o/chain/issues/${issueNumber}` },
    });
    // The session's entry is named by when it started, never by its id (l3-small, run L3,
    // L3-github-6).
    const statusText = (await client.doc(project.id, "docs/status.md")).content;
    const startedAt = (await client.session(sessionId)).startedAt ?? "";
    expect(statusText).toContain(
      `### Session started ${startedAt.slice(0, 10)} ${startedAt.slice(11, 16)} UTC`,
    );
    expect(statusText).not.toContain(sessionId);
    const statusRow = async () =>
      (await client.settings()).find(
        (s) => s.key === "project.status_issue" && s.scopeId === project.id,
      );
    expect(await statusRow()).toMatchObject({ label: "Status issue on GitHub", value: true });
    expect((await statusRow())?.description).toContain(
      `Status on GitHub: issue #${issueNumber} (pinned)`,
    );
    expect((await client.settings()).some((s) => s.key === "project.status_pull_request")).toBe(
      false,
    );
    const turnedOff = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "status_issue", value: false, project: project.id },
        },
      ],
      source: "ui",
    });
    expect(turnedOff.status).toBe("done");
    expect((await statusRow())?.value).toBe(false);
    expect((await statusRow())?.description).toContain(
      `Status stays in the app: the status issue is turned off for "${project.name}" in Settings.`,
    );
    expect((await client.docs(project.id)).find((d) => d.path === "docs/status.md")?.note).toBe(
      `Status stays in the app: the status issue is turned off for "${project.name}" in Settings.`,
    );
  }, 120_000);

  it("a project made from a brief: after its session the Docs and Files tabs read the repository as merged, and a merge on the host shows after the next session (C-57)", async () => {
    // Review of fix/decisions (2026-11-02): with the status kept in the app, nothing made or
    // refreshed this computer's copy of the repository any more. A project made from a brief
    // (no scaffold, so no copy) read every doc but Status as "missing · not written yet",
    // although README.md was on main and the rest waited in the intake's PR, and Files said
    // "Nothing written yet"; after a merge on the host, the tabs still showed the old main.
    const briefRepo = { owner: "o", name: "brief" };
    const briefBare = join(bare, "..", "brief.git");
    await run(["git", "init", "--bare", "-b", "main", briefBare]);
    const seedDir = join(bare, "..", "brief-seed");
    const seedIdentity = { name: "Seed", email: "seed@example.test" };
    const seed = new GitOps({ cwd: seedDir, identity: seedIdentity });
    await seed.clone(briefBare);
    writeFileSync(join(seedDir, "README.md"), "# brief\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ ...briefRepo, private: true, cloneUrl: briefBare });
    const brief = "A page that shows a random quote";
    const project = await client.createProject({
      name: "Brief page",
      goal: goalFromBrief(brief),
      brief,
      intake: true,
      repos: ["o/brief"],
    });
    await rt.intake.inFlight(project.id);
    const me = await client.me();
    const card = (await client.inbox(me.id)).requests.find(
      (r) => r.projectId === project.id && r.status === "open",
    );
    expect(card?.title).toMatch(/^Plan for "Brief page"/);
    const planned = (await client.sessions({ projectId: project.id })).length;
    await client.answerRequest(card?.id ?? "", {
      version: card?.version ?? 0,
      answer: "Approve and start",
    });
    const statuses = async () =>
      (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
    const sessionsEnded = async (count: number) => {
      const all = await client.sessions({ projectId: project.id });
      // By its end, not by "not running": a session is planned before it runs.
      return all.length >= count && all.every((s) => s.endedAt);
    };
    await eventually(
      () => sessionsEnded(planned + 1),
      "the session the approval started to end",
      statuses,
      60_000,
    );
    const intakePr = (await host.listPullRequests(briefRepo, { state: "open" })).find((p) =>
      /^fr\/intake-.+-docs$/.test(p.head.ref),
    );
    expect(intakePr, "the intake's docs pull request").toBeDefined();
    // README.md is on main; the intake's docs wait in its pull request; Status is in the app,
    // and on GitHub in the status issue (w8-status-write).
    await rt.statusBoard.settled();
    const briefIssue = (await host.listIssues(briefRepo, { state: "open" }))[0];
    const docs = await client.docs(project.id);
    expect(docs.find((d) => d.path === "README.md")).toMatchObject({
      exists: true,
      note: "from this PC's copy of the repository",
    });
    expect(docs.find((d) => d.path === "docs/overview.md")).toMatchObject({
      exists: false,
      note: `waiting in pull request #${intakePr?.number}: merge it to add it`,
    });
    expect(docs.find((d) => d.path === "docs/status.md")).toMatchObject({
      exists: true,
      note: `In the app; also on GitHub: issue #${briefIssue?.number}`,
    });
    const files = await client.projectFiles(project.id);
    expect(files.folder).not.toBeNull();
    expect(files.entries.map((e) => e.path)).toContain("README.md");
    expect(files.entries.map((e) => e.path)).not.toContain("docs/overview.md");

    // The person merges the intake's pull request on the host; the next session's end brings
    // this computer's copy up to date, so the tabs read the merged docs. The merge commit is the
    // seed's, under its identity: CI's runners have none of their own (testenv/src/ci-env.ts).
    await seed.fetch();
    await run([
      "git",
      "-C",
      seedDir,
      "-c",
      `user.name=${seedIdentity.name}`,
      "-c",
      `user.email=${seedIdentity.email}`,
      "merge",
      "--no-ff",
      "-m",
      "Merge the doc set",
      `origin/${intakePr?.head.ref}`,
    ]);
    await seed.push("main");
    await host.mergePullRequest(briefRepo, intakePr?.number ?? 0);
    const agentId = (await client.agents())[0]?.id ?? "";
    await client.createTask(project.id, {
      title: "Write the credits in credits.md",
      outcome: "credits.md names where the quotes come from",
      riskTier: 1,
      specialist: "coder",
    });
    const before = (await client.sessions({ projectId: project.id })).length;
    const started = await client.startSession({ agentId, projectId: project.id });
    expect(started.session?.id, await statuses()).toBeDefined();
    await eventually(
      () => sessionsEnded(before + 1),
      "the second session to end",
      statuses,
      60_000,
    );
    const after = await client.docs(project.id);
    expect(after.find((d) => d.path === "docs/overview.md")).toMatchObject({
      exists: true,
      note: "from this PC's copy of the repository",
    });
    expect((await client.doc(project.id, "docs/overview.md")).content.length).toBeGreaterThan(0);
    expect((await client.projectFiles(project.id)).entries.map((e) => e.path)).toEqual(
      expect.arrayContaining(["README.md", "docs/overview.md"]),
    );
    // Still no status pull request: the copy was refreshed without one.
    expect(
      (await host.listPullRequests(briefRepo, { state: "open" })).some(
        (p) => p.head.ref === "fr/status",
      ),
    ).toBe(false);
  }, 180_000);

  it("a second project on the same repository lists only its own docs pull requests, never the first one's scaffold (L-16)", async () => {
    // Live (2026-11-02): "The project's standard docs · pull request #1" on the Overview was a
    // scaffold PR an earlier project had left on forerunner-sandbox.
    const sharedBare = join(bare, "..", "shared.git");
    await run(["git", "init", "--bare", "-b", "main", sharedBare]);
    const seed = new GitOps({
      cwd: join(bare, "..", "shared-seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(sharedBare);
    writeFileSync(join(bare, "..", "shared-seed", "README.md"), "# shared\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ owner: "o", name: "shared", private: true, cloneUrl: sharedBare });
    const first = await client.createProject({
      name: "Shared one",
      goal: "A page in a shared repository",
      repos: ["o/shared"],
    });
    const firstDocs = (await client.projectPullRequests(first.id)).waiting.filter(
      (w) => w.kind === "docs",
    );
    expect(firstDocs.map((w) => w.branch)).toEqual(["fr/docs-scaffold"]);
    const second = await pairBeforeTheRule(rt, client, {
      name: "Shared two",
      goal: "More notes in the same repository",
      repos: ["o/shared"],
    });
    const listed = await client.projectPullRequests(second.id);
    // w8-together (W8a-left-22): the second project's scaffold opens its own docs pull request
    // on its own branch (before: none, it stopped at the first one's); never the first one's.
    expect(listed.waiting.filter((w) => w.kind === "docs").map((w) => w.branch)).toEqual([
      "fr/docs-scaffold-shared-two",
    ]);
    // Its Docs tab does not say its docs wait in the first project's pull request.
    const firstNumber = firstDocs[0]?.number;
    for (const d of await client.docs(second.id))
      expect(d.note ?? "", d.path).not.toContain(`waiting in pull request #${firstNumber}:`);
  }, 120_000);
});

// w8g-github-work, wave 8 (W8f-left-1, W8e-left-46; rule (A)): when GitHub does not answer, the
// work goes on. Through the UI's client against the real daemon: a task that could not begin
// (its repository's address not known on this computer yet) reads "Waiting for GitHub" with its
// line, and an accepted task whose pull request could not be opened reads "Accepted · pull request
// opens once GitHub answers" with its line, on GET /projects/:id/tasks and in GET
// /projects/:id/summary's Next, exact text, also after the daemon starts again. The fake daemon
// builds the same rows with the runtime's own words (`taskDisplay`, `overviewNext`).
describe("w8g-github-work, wave 8: a task that waits for GitHub says so on its row and in Next (W8f-left-1)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id/tasks and /summary: 'Waiting for GitHub' and 'Accepted · pull request opens once GitHub answers', each with its one line and its Next line, exact text, before and after a restart; never 'Failed', an address or an error code", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8g-github-wait-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    // GitHub's API answers while `off` is false; git (the bare repository) always does.
    let off = false;
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const over = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost,
    };
    let { rt, client } = await composeWithRolePlayer({}, over);
    const startAndSettle = async (projectId: string) => {
      const started = await client.startSession({ agentId: rt.agent.id, projectId });
      expect(started.result).toBe("started");
      await settleSessions(rt);
    };
    try {
      const site = await client.createProject({
        name: "Offline site",
        goal: "A site",
        repos: ["o/site"],
      });
      const NOTES = "Write the notes page in notes.md";
      const OFFLINE = "Write the offline note in offline.md";
      const notes = await client.createTask(site.id, {
        title: NOTES,
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      // GitHub does not answer and this computer never ran the project: it cannot begin.
      off = true;
      await startAndSettle(site.id);
      const rowOf = async (id: string) => (await client.tasks(site.id)).find((t) => t.id === id);
      expect({
        status: (await rowOf(notes.id))?.status,
        // w8h-github-words (W8g-ghw2-filter): its own key, the Status filter's "Waiting for
        // GitHub" (before, "waiting": "Waiting for a task").
        key: (await rowOf(notes.id))?.display?.key,
        label: (await rowOf(notes.id))?.display?.label,
        detail: (await rowOf(notes.id))?.display?.detail,
      }).toEqual({
        status: "ready",
        key: "github",
        label: "Waiting for GitHub",
        detail: "It runs at your next Start once GitHub answers.",
      });
      expect((await client.projectSummary(site.id)).next).toEqual([
        `"${NOTES}" runs at your next Start once GitHub answers.`,
      ]);
      // w8h-words-redo (W8h-ghwd-allwait): the header (and Home's card) say what all its tasks
      // wait for. Before: "0 of 1 done" with Open Tasks and no word of GitHub.
      // w8i-words-nc (W8h-wr7-ghwaitline, never cut): in words that stay true once GitHub
      // answers again (before: "Waiting for GitHub: 1 task", also after GitHub answered).
      const allWait = {
        kind: "waiting",
        text: "1 task runs at your next Start once GitHub answers",
        action: { kind: "link", label: "Open Tasks", to: `/projects/${site.id}/tasks` },
      };
      expect((await client.project(site.id)).statusLine).toEqual(allWait);
      expect((await client.projects()).find((p) => p.id === site.id)?.statusLine).toEqual(allWait);
      // GitHub answers again; before the next Start, the header and Home's card say the same
      // (the task runs at that Start), and no session started by itself.
      off = false;
      expect((await client.project(site.id)).statusLine).toEqual(allWait);
      expect((await client.projects()).find((p) => p.id === site.id)?.statusLine).toEqual(allWait);
      expect((await rowOf(notes.id))?.status).toBe("ready");
      // GitHub answers: it runs (its address is known on this computer from now on).
      await startAndSettle(site.id);
      expect((await rowOf(notes.id))?.status).toBe("done");
      // GitHub does not answer again: the next task runs from the address known here, its
      // work is kept and accepted, and its pull request waits for GitHub.
      const offline = await client.createTask(site.id, {
        title: OFFLINE,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      off = true;
      await startAndSettle(site.id);
      const expectWaits = async () => {
        const row = await rowOf(offline.id);
        expect({
          status: row?.status,
          label: row?.display?.label,
          detail: row?.display?.detail,
        }).toEqual({
          status: "done",
          label: "Accepted · pull request opens once GitHub answers",
          detail:
            "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.",
        });
        const summary = await client.projectSummary(site.id);
        expect(summary.next).toContain(
          `"${OFFLINE}": its pull request opens at your next Start once GitHub answers.`,
        );
        // w8i-redo-words (W8h-wr7-oneplace): Next says it; the Last result beside it says the
        // fact once, shorter (before: the same sentence in both).
        const last = summary.lastSession?.summary ?? "";
        expect(last).toContain(`Did 1 task: "${OFFLINE}". Its pull request waits for GitHub.`);
        expect(last).not.toContain("opens at your next Start");
        const shown = JSON.stringify(await client.tasks(site.id));
        expect(shown).not.toMatch(/Failed|unreachable|127\.0\.0\.1|connection refused/);
      };
      await expectWaits();
      // The daemon starts again on the same home: the rows and Next say the same.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, over));
      await expectWaits();
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8g-github-work, wave 8 (W8f-left-4): GET /projects/:id/tasks and GET /tasks/:id give a ready
// task another Forerunner's work holds the display key 'held', its label and Next's sentence
// (exact text) and no readyClause, from the status board's last good read (no GitHub call), also
// after the daemon starts again. The fake daemon builds the same row (`heldDisplay`).
describe("w8g-github-work, wave 8: a task another Forerunner's pull request holds reads so on GET /projects/:id/tasks (W8f-left-4)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("the same work in ada's pull request #7 that waits for her Merge: the row and the drawer say it in Next's words, with no readyClause, before and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8g-held-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const over = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost: memory,
    };
    let { rt, client } = await composeWithRolePlayer({}, over);
    try {
      const site = await client.createProject({ name: "Site", goal: "A site", repos: ["o/site"] });
      const title = "Write the about page in about.md";
      const task = await client.createTask(site.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      // What the status board's last good read kept: ada's pull request #7 for the same work
      // waits for her Merge (GitHub's words, as the reader keeps them).
      const file = (rt.statusBoard as unknown as { file(id: string): string }).file(site.id);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({
          lastRead: {
            at: rt.clock.nowIso(),
            issue: 1,
            writers: [],
            announced: [
              {
                login: "ada",
                kind: "waiting",
                title,
                files: ["about.md"],
                seenAt: rt.clock.nowIso(),
                until: null,
                number: 7,
                flagged: false,
              },
            ],
            merged: [],
          },
        }),
      );
      const said = `"${title}" waits for ada's pull request #7, which does the same work.`;
      const expectHeld = async () => {
        const row = (await client.tasks(site.id)).find((t) => t.id === task.id);
        expect({
          status: row?.status,
          key: row?.display?.key,
          label: row?.display?.label,
          detail: row?.display?.detail,
          readyClause: row?.readyClause ?? null,
        }).toEqual({
          status: "ready",
          key: "held",
          label: "Waits for ada's pull request #7",
          detail: said,
          readyClause: null,
        });
        const detail = await client.task(task.id);
        expect(detail.task.display?.key).toBe("held");
        expect(detail.task.display?.detail).toBe(said);
        expect((await client.projectSummary(site.id)).next).toEqual([said]);
      };
      await expectHeld();
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, over));
      await expectHeld();
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8g-start-money, wave 8 (W8g-ghw-B3, never cut): GET /projects/:id/start-check offers a Start
// that only opens the pull request of accepted work kept on this computer because GitHub did not
// answer (`pullRequestsWaiting`), at no cost; POST /sessions is not refused; with GitHub still
// away its log says so, and once GitHub answers the Start opens it with no model call. The fake
// daemon serves the same field and the dialog says it (start-money-w8g.test.tsx).
describe("w8g-start-money, wave 8: the start check offers the Start that opens a waiting pull request (W8g-ghw-B3)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id/start-check: blocked null and pullRequestsWaiting with the kept task, before and after a restart; POST /sessions starts; with GitHub away the log says it still waits; once GitHub answers it opens with no model call, and the check is refused again", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8g-start-pr-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    let off = false;
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const over = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost,
    };
    let { rt, client, specialistCalls, criticCalls } = await composeWithRolePlayer({}, over);
    const startAndSettle = async (projectId: string) => {
      const started = await client.startSession({ agentId: rt.agent.id, projectId });
      expect(started.result).toBe("started");
      await settleSessions(rt);
      return started.session?.id ?? "";
    };
    try {
      const site = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kept site",
          goal: "A site",
          repos: ["o/site"],
        }),
      );
      const OFFLINE = "Write the offline note in offline.md";
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(site.id, {
        title: "Write the notes page in notes.md",
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      const wrote = await startAndSettle(site.id);
      const offline = await client.createTask(site.id, {
        title: OFFLINE,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      off = true;
      await startAndSettle(site.id);
      expect((await client.tasks(site.id)).find((t) => t.id === offline.id)?.display?.label).toBe(
        "Accepted · pull request opens once GitHub answers",
      );
      const offers = async () => {
        const check = await client.startCheck(site.id);
        expect({
          blocked: check.blocked,
          runnable: check.runnable,
          pullRequestsWaiting: check.pullRequestsWaiting,
        }).toEqual({
          blocked: null,
          runnable: [],
          pullRequestsWaiting: [{ taskId: offline.id, title: OFFLINE }],
        });
      };
      await offers();
      // The daemon starts again on the same home: the same offer.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client, specialistCalls, criticCalls } = await composeWithRolePlayer({}, over));
      await offers();
      const calls = () => specialistCalls.length + criticCalls.length;
      expect(calls()).toBe(0);
      const spentBefore = (await client.costs({ projectId: site.id })).totals.usdMicro;
      // GitHub still away: the Start goes ahead and its log says the pull request still waits.
      const away = await startAndSettle(site.id);
      const awayLines = (await client.sessionEvents(away))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      const stillAway = `GitHub still did not answer: the pull request of "${OFFLINE}" opens at your next Start once it does.`;
      expect(awayLines).toContain(stillAway);
      // w8h-words-redo (W8g-sm2-badge): the result line says it once; the badge, the Sessions row
      // and the log's end line do not say "nothing could run" beside it (before: "Ended: nothing
      // could run" and "Ended: nothing could run: nothing done.").
      expect(awayLines[awayLines.length - 1]).toBe("Session over.");
      const awayPage = await client.session(away);
      expect({ badge: awayPage.statusText, result: awayPage.summary?.split("\n")[0] }).toEqual({
        badge: "Ended",
        result: stillAway,
      });
      const awayRow = (await client.projectSessions(site.id)).rows.find((r) => r.id === away);
      expect(awayRow?.endedWords).toBe("Ended");
      // w8i-redo-minor-a (W8h-wr7-gistscope): the Sessions row's gist names the GitHub wait, as
      // the result does. Before: "Nothing finished." beside "GitHub still did not answer: ...".
      expect(awayRow?.gist).toBe(`"${OFFLINE}": its pull request waits for GitHub.`);
      await offers();
      // GitHub answers: the Start opens it, with no model call and nothing spent.
      off = false;
      const opened = await startAndSettle(site.id);
      const lines = (await client.sessionEvents(opened))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l.startsWith(`GitHub answered: "${OFFLINE}" has its pull request #`)),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(lines[lines.length - 1]).toBe("Session over: 1 pull request opened.");
      // w8i-redo-minor-a (W8h-wr7-gistscope): its row says what it did (before: "Nothing
      // finished."), and its Last result says the count it gives is this session's, beside the
      // header, which counts every pull request of the project that waits (before: "Left 1
      // reviewed pull request for you to merge." beside "... 2 pull requests wait ...").
      const openedRow = (await client.projectSessions(site.id)).rows.find((r) => r.id === opened);
      expect(openedRow?.gist).toBe(`"${OFFLINE}" has its pull request now.`);
      const lastResult = (await client.projectSummary(site.id)).lastSession?.summary ?? "";
      const header = (await client.project(site.id)).statusLine?.text ?? "";
      // sk-carried-nc (W8j-fxpw-docslag): the docs pull request the first session's docs step
      // opened is open on GitHub beside the two tasks' and is counted as the session ends (before:
      // "Done: all 2 tasks. 2 pull requests wait for you to merge.", counted only once the
      // Overview had listed the pull requests).
      const open = (await memory.listPullRequests({ owner: "o", name: "site" }, { state: "open" }))
        .map((p) => p.head.ref)
        .sort();
      expect(open).toContain("fr/docs-scaffold");
      expect(open).toHaveLength(3);
      expect(header).toBe(
        "Done: all 2 tasks. 2 pull requests and the docs one wait for you to merge.",
      );
      expect(lastResult).toContain("This session left 1 reviewed pull request for you to merge.");
      // The walk of 2026-12-23, point 12: the Inbox said "Nothing needs you" and its Update had
      // no word of what waits; the session's page said plain "Done". All four say it now.
      const inbox = await client.inbox((await client.me()).id);
      expect(inbox.mergesWaiting).toEqual([
        {
          projectId: site.id,
          projectName: "Kept site",
          words: "2 pull requests and the docs one wait for you to merge.",
        },
      ]);
      expect(inbox.messages.map((m) => m.body)).toContainEqual(
        expect.stringContaining("This session left 1 reviewed pull request for you to merge."),
      );
      expect((await client.sessionTasks(wrote)).tasks.map((t) => [t.here, t.now])).toEqual([
        ["Done", "Accepted · waiting for you to merge"],
      ]);
      expect(lastResult).not.toMatch(/(?:^|\s)Left \d/);
      expect(calls()).toBe(0);
      expect((await client.costs({ projectId: site.id })).totals.usdMicro).toBe(spentBefore);
      const after = await client.startCheck(site.id);
      expect(after.pullRequestsWaiting).toEqual([]);
      expect(after.blocked?.sentence).toBe("Nothing can run: no task is ready.");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8h-github-work-rest, wave 8 (W8f-left-2, never cut: money): GET /projects/:id/tasks gives a
// ready task whose same work another Forerunner's merged pull request did (the status board's last
// good read, no GitHub call) the display key 'held', 'Done in ada's merged pull request #7', Next's
// sentence and `mergedPr`; Next, the header and the start check say it; POST /tasks/:id/action
// `mark_done` closes it as done with that pull request named, and is refused (409, in words) for a
// task that is not held so; all kept across a restart. The fake daemon answers the same.
describe("w8h-github-work-rest, wave 8: a task whose same work is merged elsewhere offers Mark done on POST /tasks/:id/action (W8f-left-2)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("ada's merged pull request #7 did the same work: the row, Next, header and start check say so; mark_done of another ready task is 409; mark_done closes it as done, before and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-merged-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const over = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost: memory,
    };
    let { rt, client } = await composeWithRolePlayer({}, over);
    try {
      const site = await client.createProject({ name: "Site", goal: "A site", repos: ["o/site"] });
      const title = "Write the about page in about.md";
      const task = await client.createTask(site.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const free = await client.createTask(site.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      // What the status board's last good read kept: ada's pull request #7 for the same work,
      // merged on GitHub (GitHub's words, as the reader keeps them).
      const file = (rt.statusBoard as unknown as { file(id: string): string }).file(site.id);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({
          lastRead: {
            at: rt.clock.nowIso(),
            issue: 1,
            writers: [],
            announced: [],
            merged: [
              {
                number: 7,
                title,
                files: ["about.md"],
                mergedAt: rt.clock.nowIso(),
                login: "ada",
                flagged: false,
              },
            ],
          },
        }),
      );
      const said = `"${title}" is done in ada's merged pull request #7: mark it done in Tasks.`;
      const label = "Done in ada's merged pull request #7";
      const expectHeld = async () => {
        const row = (await client.tasks(site.id)).find((t) => t.id === task.id);
        expect({
          status: row?.status,
          key: row?.display?.key,
          label: row?.display?.label,
          detail: row?.display?.detail,
          mergedPr: row?.display?.mergedPr,
          readyClause: row?.readyClause ?? null,
        }).toEqual({
          status: "ready",
          key: "held",
          label,
          detail: said,
          mergedPr: 7,
          readyClause: null,
        });
        expect((await client.task(task.id)).task.display?.detail).toBe(said);
        expect((await client.projectSummary(site.id)).next).toContain(said);
      };
      await expectHeld();
      // mark_done is offered only where the row offers it: the other ready task is refused.
      const freeRow = (await client.tasks(site.id)).find((t) => t.id === free.id);
      const refused = await client
        .taskAction(free.id, { version: freeRow?.version ?? 0, action: "mark_done" })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status).toBe(409);
      expect((refused as ApiError).message).toBe(
        `"Write the team list in team.md" is Ready: Mark done is not offered for it.`,
      );
      // With the other task cancelled, the header and the start check say it too.
      const freeNow = (await client.tasks(site.id)).find((t) => t.id === free.id);
      await client.taskAction(free.id, { version: freeNow?.version ?? 0, action: "cancel" });
      expect((await client.project(site.id)).statusLine?.text).toBe(
        "1 task is done in ada's merged pull request #7: mark it done",
      );
      expect((await client.startCheck(site.id)).blocked?.sentence).toBe(said);
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, over));
      await expectHeld();
      // fixup-w8h-github-work-rest (review blocking 2; design §3.5, §5 rule 11): Mark done says
      // its line with one Undo and is in Changes as the person's click. Before: `change: null`,
      // no line, no Undo, nothing in GET /changes.
      const markDone = async () => {
        const row = (await client.tasks(site.id)).find((t) => t.id === task.id);
        return client.taskAction(task.id, { version: row?.version ?? 0, action: "mark_done" });
      };
      const line = `Marked "${title}" done: ada's merged pull request #7 did its work.`;
      const marked = await markDone();
      expect({
        status: marked.status,
        label: marked.display?.label,
        sentence: marked.change?.sentence ?? null,
        undo: !!marked.change?.undoToken,
      }).toEqual({ status: "done", label, sentence: line, undo: true });
      expect((await rt.store.task.mustGet(task.id)).reason).toBe(
        "Done in ada's merged pull request #7; you marked it done.",
      );
      expect(await rt.store.run.forTask(task.id)).toEqual([]);
      const inChanges = async () =>
        (await client.changes({ projectId: site.id })).find(
          (ch) => ch.id === marked.change?.changeLogId,
        );
      expect(
        await inChanges().then((ch) => ({
          sentence: ch?.sentence,
          words: ch?.wordsUsed,
          undoable: ch?.undoable,
          byYou: ch?.humanId === rt.human.id,
        })),
      ).toEqual({ sentence: line, words: "Mark done", undoable: true, byYou: true });
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, over));
      expect((await client.tasks(site.id)).find((t) => t.id === task.id)?.display?.label).toBe(
        label,
      );
      // Its Undo, after the restart: ready again and still left to the person (row, Next, the
      // header and the start check say the merged pull request did it), nothing run.
      const undone = await client.undoChange(marked.change?.undoToken ?? "");
      expect({ status: undone.status, sentence: undone.sentence }).toEqual({
        status: "done",
        sentence: `Undone: "${title}" is open again; ada's merged pull request #7 did its work, so no Start runs it.`,
      });
      await expectHeld();
      expect((await client.project(site.id)).statusLine?.text).toBe(
        "1 task is done in ada's merged pull request #7: mark it done",
      );
      expect((await client.startCheck(site.id)).blocked?.sentence).toBe(said);
      expect((await inChanges())?.undoState).toBe("undone");
      expect(await rt.store.run.forTask(task.id)).toEqual([]);
      // Mark done again closes it again.
      expect((await markDone()).change?.sentence).toBe(line);
      expect((await client.tasks(site.id)).find((t) => t.id === task.id)?.status).toBe("done");
      // fixup-w8h-github-work-rest (review blocking 1): her Redo makes it hers to do here, also
      // once another reason replaces 'Redo asked by you' (Pause, then Resume) and after a
      // restart: Ready for her next Start, never held by the merged pull request again. Before,
      // the row read 'Done in ada's merged pull request #7' again and no Start ran it.
      const act = async (action: "redo" | "pause" | "resume") => {
        const now = (await client.tasks(site.id)).find((t) => t.id === task.id);
        return client.taskAction(task.id, { version: now?.version ?? 0, action });
      };
      await act("redo");
      await act("pause");
      await act("resume");
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, over));
      const mine = (await client.tasks(site.id)).find((t) => t.id === task.id);
      expect({
        status: mine?.status,
        key: mine?.display?.key,
        mergedPr: mine?.display?.mergedPr ?? null,
        reason: (await rt.store.task.mustGet(task.id)).reason,
      }).toEqual({ status: "ready", key: "ready", mergedPr: null, reason: "Resumed by you" });
      expect((await client.startCheck(site.id)).blocked ?? null).toBeNull();
      expect((await client.projectSummary(site.id)).next ?? []).not.toContain(said);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * w8h-github-words, wave 8 (W8h-ghw3-dialogstale, never cut): GET /projects/:id/start-check reads
 * GitHub again when the board's last read is older than a few seconds (as the session's start
 * reads it; no model money), so the Start dialog never promises a run the session then holds; a
 * second check within those seconds answers from that read. The two-homes case
 * (two-installs-feed-tail.test.ts) shows the hold that appears between two reads.
 */
describe("w8h-github-words, wave 8: the start check reads GitHub again when its last read is old (W8h-ghw3-dialogstale)", () => {
  it("GET /projects/:id/start-check: a repository project last read a minute ago is read again; a second check at once is not", async () => {
    const host = new MemoryGitHost("alice");
    await host.createRepo({ owner: "o", name: "fresh", private: true });
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host, startServices: false });
    try {
      const project = await client.createProject({
        name: "Fresh",
        goal: "A page",
        repos: ["o/fresh"],
      });
      await client.createTask(project.id, {
        title: "Write the office hours in hours.md",
        outcome: "hours.md lists the office hours",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      await rt.githubFeed.settled();
      // The board's last read, as GitHub gave it a minute ago.
      const minuteAgo = new Date(rt.clock.now() - 60_000).toISOString();
      const record = join(rt.dirs.data, "projects", project.id, "status-issue.json");
      mkdirSync(join(record, ".."), { recursive: true });
      writeFileSync(
        record,
        JSON.stringify({
          lastRead: { at: minuteAgo, issue: null, writers: [], announced: [], merged: [] },
        }),
      );
      const feedFile = join(rt.dirs.data, "projects", project.id, "github-feed.json");
      if (existsSync(feedFile)) rmSync(feedFile);
      const lastReadAt = () => rt.statusBoard.read(project.id).lastRead?.at ?? null;
      expect(lastReadAt()).toBe(minuteAgo);
      const check = await client.startCheck(project.id);
      expect(check.runnable.map((t) => t.title)).toEqual(["Write the office hours in hours.md"]);
      const read = lastReadAt();
      expect(read, "the check read GitHub again").not.toBe(minuteAgo);
      expect(Date.parse(read ?? "")).toBeGreaterThan(Date.parse(minuteAgo));
      // A second check at once answers from that read.
      await client.startCheck(project.id);
      expect(lastReadAt()).toBe(read);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

/**
 * w8g-start-tail, wave 8 (W8g-sm2-holdgone, never cut; W8g-sm2-prupdate). Accepted work kept on
 * this computer because GitHub did not answer (`PR_WAITS_REASON`), as the person meets it through
 * the UI's client: one home, the memory GitHub behind a switch (W8g-ghw-B3's case above).
 * - holdgone: when the kept work's hold file is gone (a folder removed by hand, a reinstall that
 *   kept the store), its pull request can never open. Before, the start check still listed it
 *   (`pullRequestsWaiting` read only the reason), so the Start dialog promised "opens the waiting
 *   pull request" on every Start and each session ended "Nothing could run"; the row promised the
 *   same. Now the reason is cleared, the row says what happened in one line, and the dialog
 *   promises nothing; a session that finds it first says it once in its log.
 * - prupdate: a Start whose only work was opening a waiting pull request ends completed and
 *   posts one Inbox Update with its result's line.
 */
describe("w8g-start-tail, wave 8: kept work for GitHub that is gone, and the pull request a Start opened (W8g-sm2-holdgone, W8g-sm2-prupdate)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const OFFLINE = "Write the offline note in offline.md";
  const GONE_LABEL = "Accepted · its kept work is gone";
  const GONE_DETAIL =
    "The work kept here for GitHub is not on this computer any more, so no pull request opens. Redo does it again.";

  /** A project whose OFFLINE task is accepted with its work kept here while GitHub was away. */
  async function keptSite(prefix: string) {
    const home = mkdtempSync(join(tmpdir(), prefix));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const over = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost,
    };
    const composed = await composeWithRolePlayer({}, over);
    const { rt, client } = composed;
    const startAndSettle = async (projectId: string) => {
      const started = await client.startSession({ agentId: rt.agent.id, projectId });
      expect(started.result).toBe("started");
      await settleSessions(rt);
      return started.session?.id ?? "";
    };
    const site = await client.createProject({
      name: "Kept site",
      goal: "A site",
      repos: ["o/site"],
    });
    // A first task runs with GitHub answering, so this computer has the project's copy.
    await client.createTask(site.id, {
      title: "Write the notes page in notes.md",
      outcome: "notes.md holds the notes",
      riskTier: 1,
      specialist: "coder",
    });
    await startAndSettle(site.id);
    const offline = await client.createTask(site.id, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    github.off = true;
    await startAndSettle(site.id);
    const rowOf = async (c: DaemonClient) =>
      (await c.tasks(site.id)).find((t) => t.id === offline.id)?.display;
    expect((await rowOf(client))?.label).toBe("Accepted · pull request opens once GitHub answers");
    // The kept work's hold file, where the task's folder keeps it.
    const held = join(rt.dirs.worktrees, offline.id, ".git", PUSH_HELD_FILE);
    expect(existsSync(held)).toBe(true);
    return { ...composed, over, github, site, offline, held, rowOf, startAndSettle };
  }

  it("holdgone: the hold file removed, GitHub answering again: GET /projects/:id/start-check promises nothing and POST /sessions is refused in its sentence; the row and drawer say the kept work is gone in one line; Next no longer promises it; the same after a restart; no model call", async () => {
    const k = await keptSite("fr-ui-real-w8h-holdgone-");
    let { rt, client } = k;
    try {
      rmSync(k.held);
      k.github.off = false;
      const calls = () => k.specialistCalls.length + k.criticCalls.length;
      const callsBefore = calls();
      const said = async () => {
        const check = await client.startCheck(k.site.id);
        // w8i-redo-words (W8h-st2-polish): the refusal says Redo, and the dialog no "Give your
        // agent work first" (`holds`); before, "Nothing can run: no task is ready.".
        const goneBlocked = `Nothing can run: the kept work of "${OFFLINE}" is gone; Redo it in Tasks.`;
        expect({
          blocked: check.blocked?.sentence ?? null,
          holds: check.blocked?.holds ?? null,
          pullRequestsWaiting: check.pullRequestsWaiting,
          runnable: check.runnable,
        }).toEqual({
          blocked: goneBlocked,
          holds: "kept_gone",
          pullRequestsWaiting: [],
          runnable: [],
        });
        const refused = await client
          .startSession({ agentId: rt.agent.id, projectId: k.site.id, trigger: "manual" })
          .then(
            () => null,
            (e: unknown) => describeError(e),
          );
        expect(refused).toBe(goneBlocked);
        expect(await k.rowOf(client)).toMatchObject({ label: GONE_LABEL, detail: GONE_DETAIL });
        expect((await client.task(k.offline.id)).task.display).toMatchObject({
          label: GONE_LABEL,
          detail: GONE_DETAIL,
        });
        // Next and the Last result (the session that kept it said it would open) read true now.
        const summary = await client.projectSummary(k.site.id);
        expect(JSON.stringify(summary.next)).not.toContain(OFFLINE);
        const last = summary.lastSession?.summary ?? "";
        // w8i-redo-words (W8h-st2-polish): the title once; before, 'Did 1 task: "X". "X": the
        // work kept here for GitHub is not on this computer any more, ...'.
        expect(last.split("\n")[0]).toBe(
          `Did 1 task: "${OFFLINE}". The work kept here for GitHub is not on this computer any more, so no pull request opens. Redo does it again.`,
        );
        expect(last).not.toContain("opens at your next Start");
        // w8i-redo-words (W8h-st2-polish): the Overview no longer lists the change that is gone
        // (before, "Changed by the last session: offline.md").
        expect(summary.lastSession?.changedFiles ?? []).not.toContain("offline.md");
      };
      await said();
      // The daemon starts again on the same home: still nothing promised, the row unchanged.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, k.over));
      await said();
      expect(calls()).toBe(callsBefore);
      expect(
        (await rt.store.session.forProject(k.site.id)).filter((s) => !isIntakeSession(s)),
      ).toHaveLength(2);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("holdgone: a session that finds the kept work gone first (a start nobody pressed, another task ready) says it once in its log, and the row says the same", async () => {
    const k = await keptSite("fr-ui-real-w8h-holdgone-run-");
    const { rt, client } = k;
    try {
      await client.createTask(k.site.id, {
        title: "Write the contact page in contact.md",
        outcome: "contact.md lists the contact",
        riskTier: 1,
        specialist: "coder",
      });
      // Gone after the last screen read it: the session is the first to find it.
      rmSync(k.held);
      k.github.off = false;
      const entry = await rt.scheduler.requestStart({
        agentId: rt.agent.id,
        projectId: k.site.id,
        trigger: "manual",
        by: "hands_off",
        reason: "a start nobody pressed",
      });
      await rt.scheduler.runOutcome(entry.id);
      await settleSessions(rt);
      const session = (await rt.store.session.forProject(k.site.id))
        .filter((s) => !isIntakeSession(s))
        .at(0); // newest first
      const lines = (await client.sessionEvents(session?.id ?? ""))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter(
          (l) =>
            l ===
            `"${OFFLINE}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
        ),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(await k.rowOf(client)).toMatchObject({ label: GONE_LABEL, detail: GONE_DETAIL });
      expect((await client.startCheck(k.site.id)).pullRequestsWaiting).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("holdgone, two computers: work the laptop kept for GitHub is not gone for her desk (one store, its own folders): the desk's start check promises nothing and refuses its Start, its row, drawer, Next and Last result say the pull request opens on her other computer, and the laptop's next Start opens it", async () => {
    const k = await keptSite("fr-ui-real-w8h-holdgone-desk-");
    let { rt, client } = k;
    const deskHome = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-holdgone-desk-b-"));
    homes.push(deskHome);
    const WAITS_LABEL = "Accepted · pull request opens once GitHub answers";
    const WAITS_DETAIL =
      "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.";
    // fixup-w8g-start-tail (review blocking 1): the desk cannot open it; it says where it opens.
    const THERE_LABEL = "Accepted · pull request opens on your other computer";
    const THERE_DETAIL =
      "Its work is kept on your other computer; a Start there opens its pull request once GitHub answers.";
    const THERE_NEXT = `"${OFFLINE}": its pull request opens at a Start on your other computer once GitHub answers.`;
    try {
      k.github.off = false;
      const humanId = rt.human.id;
      const sessionsBefore = (await rt.store.session.forProject(k.site.id)).length;
      await settleSessions(rt);
      await rt.close();
      const desk = await composeWithRolePlayer(
        {},
        {
          ...k.over,
          env: { FORERUNNER_HOME: deskHome, FORERUNNER_HUMAN: humanId },
          dirs: appDirs({ env: { FORERUNNER_HOME: deskHome } }),
        },
      );
      try {
        expect(desk.rt.human.id).toBe(humanId);
        // Before: the desk's check listed it ('This session opens the waiting pull request of
        // ...; it costs nothing.'), Start was not refused, and each Start there ended "Nothing
        // could run". The desk cannot open it: its Start dialog promises nothing.
        const check = await desk.client.startCheck(k.site.id);
        expect({
          blocked: check.blocked?.sentence ?? null,
          pullRequestsWaiting: check.pullRequestsWaiting,
          runnable: check.runnable,
        }).toEqual({
          blocked: "Nothing can run: no task is ready.",
          pullRequestsWaiting: [],
          runnable: [],
        });
        const refused = await desk.client
          .startSession({ agentId: desk.rt.agent.id, projectId: k.site.id, trigger: "manual" })
          .then(
            () => null,
            (e: unknown) => describeError(e),
          );
        expect(refused).toBe("Nothing can run: no task is ready.");
        // Her desk has no copy of that work, but it is not gone: it is on her laptop, and the
        // row says so (before: "Its work is kept on this computer, ...").
        expect(await k.rowOf(desk.client)).toMatchObject({
          label: THERE_LABEL,
          tone: "good",
          detail: THERE_DETAIL,
        });
        expect((await desk.client.task(k.offline.id)).task.display).toMatchObject({
          label: THERE_LABEL,
          detail: THERE_DETAIL,
        });
        // Next says where (the laptop's session said "at your next Start"); the Last result beside
        // it says the fact once, shorter (w8i-redo-words, W8h-wr7-oneplace: before, THERE_NEXT).
        const summary = await desk.client.projectSummary(k.site.id);
        expect(summary.next).toContain(THERE_NEXT);
        expect(JSON.stringify(summary.next)).not.toContain("opens at your next Start");
        const last = summary.lastSession?.summary ?? "";
        expect(last.split("\n")[0]).toBe(
          `Did 1 task: "${OFFLINE}". Its pull request waits for GitHub.`,
        );
        expect(last).not.toContain("opens at your next Start");
        // The session page, with no Next beside it, keeps where.
        const page = (await desk.client.session(summary.lastSession?.id ?? "")).summary ?? "";
        expect(page.split("\n")[0]).toBe(`Did 1 task: "${OFFLINE}". ${THERE_NEXT}`);
        expect(THERE_DETAIL.length).toBeLessThanOrEqual(100);
        // The desk made no model call.
        expect(desk.specialistCalls.length + desk.criticCalls.length).toBe(0);
      } finally {
        await settleSessions(desk.rt);
        await desk.rt.close();
      }
      // The laptop (the same store, read again): still waiting here, and still promised here.
      ({ rt, client } = await composeWithRolePlayer({}, k.over));
      expect(await k.rowOf(client)).toMatchObject({ label: WAITS_LABEL, detail: WAITS_DETAIL });
      const here = await client.startCheck(k.site.id);
      expect({
        blocked: here.blocked?.sentence ?? null,
        pullRequestsWaiting: here.pullRequestsWaiting,
      }).toEqual({
        blocked: null,
        pullRequestsWaiting: [{ taskId: k.offline.id, title: OFFLINE }],
      });
      expect(
        ((await client.projectSummary(k.site.id)).next ?? []).filter((l) => l.includes(OFFLINE)),
      ).toEqual([`"${OFFLINE}": its pull request opens at your next Start once GitHub answers.`]);
      // The desk started no session.
      expect((await rt.store.session.forProject(k.site.id)).length).toBe(sessionsBefore);
      const started = await client.startSession({ agentId: rt.agent.id, projectId: k.site.id });
      await settleSessions(rt);
      const lines = (await client.sessionEvents(started.session?.id ?? ""))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l.startsWith(`GitHub answered: "${OFFLINE}" has its pull request #`)),
        lines.join("\n"),
      ).toHaveLength(1);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("holdgone, two computers: a session her desk runs for other work leaves the work her laptop kept for GitHub waiting: no gone mark and no line about it in the desk's log, its row still says it opens on her other computer, and the laptop's next Start opens it", async () => {
    // fixup-w8g-start-tail (review blocking 1's sibling): the runner's own check at a session's
    // start (`openOrKeepWaiting`), which no case reached: the desk's executor answers `none` for
    // the laptop's kept work (no hold in the desk's folders), and only work this computer kept
    // may be called gone there.
    const k = await keptSite("fr-ui-real-w8h-holdgone-deskrun-");
    let { rt, client } = k;
    const deskHome = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-holdgone-deskrun-b-"));
    homes.push(deskHome);
    const CONTACT = "Write the contact page in contact.md";
    const THERE_LABEL = "Accepted · pull request opens on your other computer";
    const THERE_DETAIL =
      "Its work is kept on your other computer; a Start there opens its pull request once GitHub answers.";
    try {
      k.github.off = false;
      const humanId = rt.human.id;
      await settleSessions(rt);
      await rt.close();
      const desk = await composeWithRolePlayer(
        {},
        {
          ...k.over,
          env: { FORERUNNER_HOME: deskHome, FORERUNNER_HUMAN: humanId },
          dirs: appDirs({ env: { FORERUNNER_HOME: deskHome } }),
        },
      );
      try {
        expect(desk.rt.human.id).toBe(humanId);
        const contact = await desk.client.createTask(k.site.id, {
          title: CONTACT,
          outcome: "contact.md lists the contact",
          riskTier: 1,
          specialist: "coder",
        });
        // The desk's Start dialog offers the contact page only.
        const check = await desk.client.startCheck(k.site.id);
        expect({
          blocked: check.blocked?.sentence ?? null,
          pullRequestsWaiting: check.pullRequestsWaiting,
        }).toEqual({ blocked: null, pullRequestsWaiting: [] });
        const started = await desk.client.startSession({
          agentId: desk.rt.agent.id,
          projectId: k.site.id,
        });
        expect(started.result).toBe("started");
        await settleSessions(desk.rt);
        expect((await desk.client.task(contact.id)).task.status).toBe("done");
        const lines = (await desk.client.sessionEvents(started.session?.id ?? ""))
          .filter((e) => e.audience === "person")
          .map((e) => e.text);
        // Before the runner's check (the first version of W8g-sm2-holdgone): '"Write the
        // offline note in offline.md": the work kept here for GitHub is not on this computer
        // any more, ...', and the laptop's row said its kept work is gone.
        expect(
          lines.filter((l) => l.includes(OFFLINE)),
          lines.join("\n"),
        ).toEqual([]);
        expect(await k.rowOf(desk.client)).toMatchObject({
          label: THERE_LABEL,
          detail: THERE_DETAIL,
        });
      } finally {
        await settleSessions(desk.rt);
        await desk.rt.close();
      }
      // The laptop (the same store, read again): still waiting here, and its Start opens it.
      ({ rt, client } = await composeWithRolePlayer({}, k.over));
      expect((await k.rowOf(client))?.label).toBe(
        "Accepted · pull request opens once GitHub answers",
      );
      expect((await client.startCheck(k.site.id)).pullRequestsWaiting).toEqual([
        { taskId: k.offline.id, title: OFFLINE },
      ]);
      const opened = await client.startSession({ agentId: rt.agent.id, projectId: k.site.id });
      await settleSessions(rt);
      const laptopLines = (await client.sessionEvents(opened.session?.id ?? ""))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        laptopLines.filter((l) =>
          l.startsWith(`GitHub answered: "${OFFLINE}" has its pull request #`),
        ),
        laptopLines.join("\n"),
      ).toHaveLength(1);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("prupdate: GitHub answers and the person's Start opens the waiting pull request and nothing else: the session ends completed and posts one Inbox Update, 'Kept site: GitHub answered: \"...\" has its pull request #N now.'", async () => {
    const k = await keptSite("fr-ui-real-w8h-prupdate-");
    const { rt, client } = k;
    try {
      k.github.off = false;
      const me = await client.me();
      const before = (await client.inbox(me.id)).messages.map((m) => m.id);
      const opened = await k.startAndSettle(k.site.id);
      expect((await client.session(opened)).status).toBe("completed");
      const number = Number(
        /\/pull\/(\d+)/.exec((await client.task(k.offline.id)).task.prUrl ?? "")?.[1] ?? 0,
      );
      expect(number).toBeGreaterThan(0);
      const updates = (await client.inbox(me.id)).messages.filter(
        (m) => !before.includes(m.id) && m.projectId === k.site.id,
      );
      expect(updates.map((m) => m.body)).toEqual([
        `Kept site: GitHub answered: "${OFFLINE}" has its pull request #${number} now.`,
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8f-words-fake, wave 8 (W8h-ghwd-header, never cut: a false sentence; the sibling of
// W8g-ghw2-lastresult). The Overview header and Home said "Done: all 2 tasks. 1 pull request
// waits for you to merge." with no word of the accepted task whose pull request had not opened
// yet because GitHub did not answer (its row: "Accepted · pull request opens once GitHub
// answers"); the review read "2 pull requests wait" where one had not opened. Only opened pull
// requests wait for the person's Merge, and the others' wait is said in the same line.
describe("w8f-words-fake, wave 8: the Done line counts only opened pull requests as waiting to merge (W8h-ghwd-header)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id and GET /projects: one opened, one that opens once GitHub answers; after the Start that opens it, two wait for your merge", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-wf-header-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost,
      },
    );
    try {
      const startAndSettle = async (projectId: string) => {
        const started = await client.startSession({ agentId: rt.agent.id, projectId });
        expect(started.result).toBe("started");
        await settleSessions(rt);
      };
      const site = await youPressMerge(
        rt,
        await client.createProject({
          name: "Club notes",
          goal: "The notes and the opening hours",
          repos: ["o/site"],
        }),
      );
      // A first task runs with GitHub answering: its pull request opens and waits for Merge.
      await client.createTask(site.id, {
        title: "Write the notes page in notes.md",
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndSettle(site.id);
      // The second is accepted while GitHub does not answer: its work is kept here.
      await client.createTask(site.id, {
        title: "Write the opening hours in open.md",
        outcome: "open.md holds the hours",
        riskTier: 1,
        specialist: "coder",
      });
      github.off = true;
      await startAndSettle(site.id);
      const rows = async () =>
        (await client.tasks(site.id)).map((t) => `${t.title}=${t.display?.label}`).join(", ");
      expect(await rows()).toBe(
        "Write the notes page in notes.md=Accepted · waiting for you to merge, Write the opening hours in open.md=Accepted · pull request opens once GitHub answers",
      );
      const overview = { kind: "link", label: "Open Overview", to: `/projects/${site.id}` };
      // w8i-redo-minor-a (W8h-wr7-doneline): within 80 characters, one count sentence; the
      // Overview's Next says when the kept one opens. Before: '... 1 pull request waits for you
      // to merge, and 1 opens at your next Start once GitHub answers.' (108).
      // w8j-start-truth (W8i-ma-donecount): the kept one is not counted as waiting for you
      // (before: "Done: all 2 tasks. 2 pull requests wait for you on the Overview.").
      // sk-carried-nc (W8j-fxpw-docslag): the first session's docs step opened the docs pull
      // request, and it is counted as that session ends (before: counted only once the Overview
      // listed the pull requests, so this line left it out). With the docs one named, the short
      // form has no room for "1 pull request opens later"; the Overview's Next names the kept one
      // (W8j-rvst-opensvague, kept on purpose). Before: "Done: all 2 tasks. 1 pull request waits
      // for you; 1 pull request opens later."
      const docsOpen = async () =>
        (await memory.listPullRequests({ owner: "o", name: "site" }, { state: "open" })).map(
          (p) => p.head.ref,
        );
      expect(await docsOpen()).toContain("fr/docs-scaffold");
      const both =
        "Done: all 2 tasks. 1 pull request and the docs one wait for you on the Overview.";
      expect((await client.project(site.id)).statusLine, await rows()).toMatchObject({
        kind: "done",
        text: both,
        action: overview,
      });
      // Home says the same.
      expect((await client.projects()).find((p) => p.id === site.id)?.statusLine?.text).toBe(both);
      // GitHub answers again; the person's Start opens the kept pull request. Until that Start
      // the header keeps saying so (w8h-words-redo, W8h-wf6-headeropens: before, "1 opens once
      // GitHub answers" promised it would open by itself once GitHub answered).
      github.off = false;
      expect((await client.project(site.id)).statusLine?.text).toBe(both);
      await startAndSettle(site.id);
      expect(await rows()).toBe(
        "Write the notes page in notes.md=Accepted · waiting for you to merge, Write the opening hours in open.md=Accepted · waiting for you to merge",
      );
      expect(await docsOpen()).toHaveLength(3);
      expect((await client.project(site.id)).statusLine).toMatchObject({
        text: "Done: all 2 tasks. 2 pull requests and the docs one wait for you to merge.",
        action: overview,
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * w8i-words-nc, wave 8 (W8h-st2-grouped, never cut). A session that kept two tasks' work for
 * GitHub stores one grouped sentence ('"A" and "B": their pull requests open at your next Start
 * once GitHub answers.'). Once A's kept work is gone, the chat (the first thing the person opens,
 * before any screen) is told what is true: A's row says its kept work is gone, and the Last
 * session keeps B's promise only. Before: chat saw the gone mark only after a screen or a start
 * check had run the sweep, and the grouped sentence was never rewritten, so the chat model was
 * told both pull requests would open.
 */
describe("w8i-words-nc, wave 8: a grouped pull-request promise after one task's kept work is gone, as the chat is told it (W8h-st2-grouped)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const A = "Write the offline note in offline.md";
  const B = "Write the help page in help.md";

  it("two tasks kept while GitHub was away, A's hold file removed, GitHub back: the chat's facts read A's kept work as gone and the Last session promises only B's pull request; the Overview then says the same (B's promise in Next, its Last result shorter)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-grouped-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const { rt, client, chatCalls } = await composeWithRolePlayer(
      {},
      {
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost,
      },
    );
    try {
      const startAndSettle = async (projectId: string) => {
        const started = await client.startSession({ agentId: rt.agent.id, projectId });
        expect(started.result).toBe("started");
        await settleSessions(rt);
      };
      const site = await client.createProject({
        name: "Kept site",
        goal: "A site",
        repos: ["o/site"],
      });
      await client.createTask(site.id, {
        title: "Write the notes page in notes.md",
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndSettle(site.id);
      const a = await client.createTask(site.id, {
        title: A,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      await client.createTask(site.id, {
        title: B,
        outcome: "help.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      github.off = true;
      await startAndSettle(site.id);
      const grouped = `"${A}" and "${B}": their pull requests open at your next Start once GitHub answers.`;
      // w8i-redo-minor-b (W8i-rw-groupedrepeat): the stored result keeps the grouped sentence; the
      // Overview says it once, beside Next's line for each (before: the grouped sentence there too).
      const storedLast = (
        (await rt.store.project.mustGet(site.id)).summary_cache as {
          last_session?: { summary?: string };
        }
      ).last_session?.summary;
      expect(storedLast ?? "").toContain(grouped);
      const beside = (await client.projectSummary(site.id)).lastSession?.summary ?? "";
      expect(beside).toContain("Their pull requests wait for GitHub.");
      expect(beside).not.toContain(grouped);
      // A's kept work is gone from this computer (its folder removed by hand); GitHub answers.
      rmSync(join(rt.dirs.worktrees, a.id, ".git", PUSH_HELD_FILE));
      github.off = false;
      // The first thing the person does is ask the chat: no screen has run the sweep.
      await client.chat({
        humanId: rt.human.id,
        agentId: rt.agent.id,
        projectId: site.id,
        projectTab: true,
        text: "Where does Kept site stand?",
        source: "text",
      });
      const told = JSON.stringify(chatCalls.at(-1) ?? {});
      // live-early (W8j-lce-quotedstatus): "status:" and the badge in lower case after the title,
      // its " · " read as ", ".
      expect(told).toContain(`- \\"${A}\\": status: accepted, its kept work is gone`);
      expect(told).toContain(
        `\\"${B}\\": its pull request opens at your next Start once GitHub answers. \\"${A}\\": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
      );
      expect(told).not.toContain("their pull requests open at your next Start");
      // The Overview reads the same: B's promise in Next, and the Last result beside it says the
      // fact shorter (w8i-redo-words, W8h-wr7-oneplace: before, the same sentence in both).
      const overview = await client.projectSummary(site.id);
      const last = overview.lastSession?.summary ?? "";
      expect(overview.next).toContain(
        `"${B}": its pull request opens at your next Start once GitHub answers.`,
      );
      expect(last).toContain(
        `"${B}": its pull request waits for GitHub. "${A}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
      );
      expect(last).not.toContain(grouped);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * live-early fixup 5, the sweep (W8j-stf-sourcewords). A session that kept four tasks' work for
 * GitHub names three in its grouped sentence, then "and 1 more" ('"A", "B", "C" and 1 more: their
 * pull requests open at your next Start once GitHub answers.'). The task not named was kept by
 * the same session, so it is in the same state as the named ones. Before, once every task's kept
 * work was gone, the session page and the Overview's Last result still promised its pull request
 * ("One other task: its pull request opens at your next Start once GitHub answers.") beside the
 * gone sentence for the three named ones.
 */
describe("live-early fixup 5: a grouped pull-request promise of four kept tasks after all their kept work is gone (W8j-stf-sourcewords)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("four tasks kept while GitHub was away, all four hold files removed, GitHub back: the session page and the Overview's Last result say the kept work of all four is gone and promise no pull request", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-fixup5-four-"));
    homes.push(home);
    const bare = join(home, "four.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# four\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "four", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost,
      },
    );
    try {
      const startAndSettle = async (projectId: string): Promise<string> => {
        const started = await client.startSession({ agentId: rt.agent.id, projectId });
        expect(started.result).toBe("started");
        await settleSessions(rt);
        return started.session?.id ?? "";
      };
      const site = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: ["o/four"],
      });
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(site.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndSettle(site.id);
      const TITLES = ["one", "two", "three", "four"].map((n) => `Write kite/${n}.txt`);
      const kept: string[] = [];
      for (const title of TITLES)
        kept.push(
          (
            await client.createTask(site.id, {
              title,
              outcome: `${title.slice(6)} holds one line`,
              riskTier: 1,
              specialist: "coder",
            })
          ).id,
        );
      // GitHub does not answer: the four tasks' work is kept on this computer and accepted.
      github.off = true;
      const id = await startAndSettle(site.id);
      const q = TITLES.map((t) => `"${t}"`);
      const promise = `${q[0]}, ${q[1]}, ${q[2]} and 1 more: their pull requests open at your next Start once GitHub answers.`;
      expect((await client.session(id)).summary ?? "").toContain(promise);
      expect(
        ((await client.startCheck(site.id)).pullRequestsWaiting ?? []).map((p) => p.title),
      ).toEqual(TITLES);

      // All four tasks' kept work goes from this computer (the hold files removed by hand), and
      // GitHub answers again.
      for (const taskId of kept) rmSync(join(rt.dirs.worktrees, taskId, ".git", PUSH_HELD_FILE));
      github.off = false;
      expect((await client.startCheck(site.id)).pullRequestsWaiting ?? []).toEqual([]);
      for (const t of await client.tasks(site.id))
        if (TITLES.includes(t.title))
          expect(t.display?.label, t.title).toBe("Accepted · its kept work is gone");
      const overview = await client.projectSummary(site.id);
      expect((overview.next ?? []).join("\n")).not.toMatch(/pull request/);
      const page = (await client.session(id)).summary ?? "";
      const last = overview.lastSession?.summary ?? "";
      for (const text of [page, last]) {
        expect(text, text).toContain(
          `Did 4 tasks: ${q[0]}, ${q[1]}, ${q[2]} and 1 more. Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
        );
        expect(text).not.toMatch(/opens? at your next Start|wait for GitHub|One other task/);
      }
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8i-tests-carried, wave 8 (W8e-left-70; W8d-left-23's L4i-left-9): the Last result's "Since
// then" line for a pull request the session left that was closed without merging since (Close on
// the Overview, a Cancel, a close on GitHub). Built in daemon/views.ts mergedSinceLine; no case
// read it through the UI's client.
describe("w8i-tests-carried, wave 8: the Last result says a pull request was closed without merging since (W8e-left-70)", () => {
  it("GET /projects/:id/summary: 'Since then: #12 was closed without merging.', beside one merged since", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Kite club", goal: "The club's pages" });
      const task = async (title: string) =>
        rt.store.task.insert({
          project_id: project.id,
          title,
          outcome: `${title} is written`,
          acceptance_criteria: ["written"],
          risk_tier: 1,
          status: "done",
          priority: 5,
        });
      const closedTask = await task("Write kite/club.txt");
      const mergedTask = await task("Write kite/day.txt");
      const session = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 5_000_000,
        step_cap: 100,
        spent_usd_micro: 0,
        steps: 0,
        status: "completed",
        summary: "Did 2 tasks. Left 2 reviewed pull requests for you to merge.",
        handoff: {
          merges: [
            { task_id: closedTask.id, status: "left_to_you" },
            { task_id: mergedTask.id, status: "left_to_you" },
          ],
        },
        runner: "pc",
        ended_at: rt.clock.nowIso(),
      } as never);
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        summary_cache: {
          ...(row.summary_cache as object),
          last_session: {
            id: session.id,
            summary: "Did 2 tasks. Left 2 reviewed pull requests for you to merge.",
            stop_reason: "completed",
            ended_at: rt.clock.nowIso(),
          },
        },
      } as never);
      const record = (taskId: string, pr: number, state: string, outcome: string | null) =>
        rt.store.mergeRecord.insert({
          task_id: taskId,
          project_id: project.id,
          agent_id: rt.agent.id,
          pr_number: pr,
          pr_url: `https://github.test/o/kites/pull/${pr}`,
          reviewed_head_sha: "a".repeat(40),
          state,
          last_outcome: outcome,
          approval: state === "merged" ? "person" : "none",
        } as never);
      await record(closedTask.id, 12, "left_to_you", "closed");
      await record(mergedTask.id, 13, "merged", null);
      const summary = await client.projectSummary(project.id);
      expect(summary.lastSession?.since).toEqual([
        "Since then: merged #13. #12 was closed without merging.",
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-rw-fakebeside): the real twin of the fake's case in
 * redo-minor-b-w8i.test.tsx. GET /projects/:id/summary reads the Last result beside Next
 * (`lastResultBesideNext`, W8h-wr7-oneplace): a waiting pull request's sentence Next says word for
 * word is said once, in Next; the Last result keeps 'Its pull request waits for GitHub.'. The
 * stored text keeps the full sentence (the session page and chat read it there).
 */
describe("w8i-redo-minor-b, wave 8: the Last result beside Next says a waiting pull request once (W8i-rw-fakebeside)", () => {
  it("a done task whose pull request waits for GitHub and a stored 'Did 1 task' result: the summary's Last result is short, Next says when it opens; the same after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-beside-"));
    const env = { FORERUNNER_HOME: home };
    const persisted = {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    let { rt, client } = await composeWithRolePlayer({}, persisted);
    try {
      const project = await client.createProject({ name: "Site", goal: "A small site" });
      const title = "Decide the versioning scheme";
      const task = await client.createTask(project.id, {
        title,
        outcome: "versions.md says the scheme",
        specialist: "coder",
      });
      await rt.store.task.patch(task.id, { status: "done", reason: PR_WAITS_REASON } as never);
      // Its work is kept in its task folder on this computer (the hold a refused push leaves).
      mkdirSync(join(rt.dirs.worktrees, task.id, ".git"), { recursive: true });
      writeFileSync(join(rt.dirs.worktrees, task.id, ".git", PUSH_HELD_FILE), "{}\n", "utf8");
      const line = prWaitsNext(title);
      const stored = `Did 1 task: "${title}". ${line}`;
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        summary_cache: {
          ...(row.summary_cache as object),
          last_session: {
            id: "s-w8i-beside",
            summary: stored,
            stop_reason: "completed",
            ended_at: "2026-12-03T08:10:00.000Z",
            spent_usd_micro: 0,
          },
        },
      } as never);
      const expectBeside = async () => {
        const summary = await client.projectSummary(project.id);
        expect(summary.next).toContain(line);
        expect(summary.lastSession?.summary).toBe(
          `Did 1 task: "${title}". Its pull request waits for GitHub.`,
        );
      };
      await expectBeside();
      // The stored text keeps the whole sentence.
      expect(
        (
          (await rt.store.project.mustGet(project.id)).summary_cache as {
            last_session?: { summary?: string };
          }
        ).last_session?.summary,
      ).toBe(stored);
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, persisted));
      await expectBeside();
    } finally {
      await settleSessions(rt);
      await rt.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-rw-groupedrepeat, design section 5: one place per fact): the
 * Overview's Last result beside Next compared Next's lines word for word, so two waiting pull
 * requests (one grouped sentence in the result, a line each in Next) were said twice, as was a
 * title over 60 characters whose cut ends on a dot (shortened one way in each). Now by meaning.
 */
describe("w8i-redo-minor-b, wave 8: the Last result beside Next says two waiting pull requests once (W8i-rw-groupedrepeat)", () => {
  it("two accepted tasks kept for GitHub, one with a long title whose cut ends on a dot: GET /projects/:id/summary's Last result reads 'Their pull requests wait for GitHub.', Next names each; the same after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-grouped-"));
    const env = { FORERUNNER_HOME: home };
    const persisted = {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    let { rt, client } = await composeWithRolePlayer({}, persisted);
    try {
      const project = await client.createProject({ name: "Site", goal: "A small site" });
      const LONG =
        "Check every link on the site and fix the broken one first. Then write the report.";
      const SHORT = "Write the help page in help.md";
      for (const title of [LONG, SHORT]) {
        const task = await client.createTask(project.id, {
          title,
          outcome: "the work is done",
          specialist: "coder",
        });
        await rt.store.task.patch(task.id, { status: "done", reason: PR_WAITS_REASON } as never);
        // Its work is kept in its task folder on this computer (the hold a refused push leaves).
        mkdirSync(join(rt.dirs.worktrees, task.id, ".git"), { recursive: true });
        writeFileSync(join(rt.dirs.worktrees, task.id, ".git", PUSH_HELD_FILE), "{}\n", "utf8");
      }
      // As the session wrote it (result.ts): the Did line, then one sentence for both.
      const stored = `Did 2 tasks: "${LONG}" and "${SHORT}". ${prWaitsResultLine([LONG, SHORT])}`;
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        summary_cache: {
          ...(row.summary_cache as object),
          last_session: {
            id: "s-w8i-grouped",
            summary: stored,
            stop_reason: "completed",
            ended_at: "2026-12-03T08:10:00.000Z",
            spent_usd_micro: 0,
          },
        },
      } as never);
      const expectOnce = async () => {
        const summary = await client.projectSummary(project.id);
        expect([...(summary.next ?? [])].sort()).toEqual(
          [
            '"Check every link on the site and fix the broken one first.…": its pull request opens at your next Start once GitHub answers.',
            `"${SHORT}": its pull request opens at your next Start once GitHub answers.`,
          ].sort(),
        );
        // Before: the grouped sentence '"Check ... first…" and "Write the help page in
        // help.md": their pull requests open at your next Start once GitHub answers.' beside them.
        expect(summary.lastSession?.summary).toBe(
          `Did 2 tasks: "${LONG}" and "${SHORT}". Their pull requests wait for GitHub.`,
        );
      };
      await expectOnce();
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, persisted));
      await expectOnce();
    } finally {
      await settleSessions(rt);
      await rt.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-rw-blockerlength): the real twin of the fake's cases in
 * redo-minor-b-w8i.test.tsx. GET /projects/:id/start-check's kept-gone blocker named three
 * titles of up to 60 characters each, then "and N more" (about 230 characters); it names one
 * and a count within 100 characters, as the held-by-others blocker does. It carries how many
 * drafts the project has (`drafts`), so the Start dialog keeps its Make ready hint beside it
 * (before, the hint went with "Give your agent work first").
 */
describe("w8i-redo-minor-b, wave 8: the kept-gone blocker names one task and a count, and the drafts (W8i-rw-blockerlength)", () => {
  it("four accepted tasks whose kept work is gone and a draft: the start check and POST /sessions say one line within 100 characters with drafts 1; the same after a restart; with the draft cancelled, no drafts", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-keptgone-"));
    const env = { FORERUNNER_HOME: home };
    const persisted = {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    let { rt, client } = await composeWithRolePlayer({}, persisted);
    try {
      const project = await client.createProject({ name: "Recipes", goal: "A recipe site" });
      const titles = [
        "Write the offline note in offline.md",
        "Rewrite the whole help page so that every step has its own picture",
        "Move the photos of every recipe into one folder and rename them all",
        "Add a print button to each recipe page that prints only the recipe",
      ];
      for (const title of titles) {
        const task = await client.createTask(project.id, {
          title,
          outcome: "the site has it",
          specialist: "coder",
        });
        await rt.store.task.patch(task.id, {
          status: "done",
          reason: PR_KEPT_GONE_REASON,
        } as never);
      }
      const draft = await client.createTask(project.id, {
        title: "Write the contact page",
        outcome: "contact.md says how to write to us",
        specialist: "coder",
      });
      await rt.store.task.patch(draft.id, { status: "draft" } as never);
      const sentence =
        'Nothing can run: the kept work of "Write the offline note…" and 3 more is gone; Redo them in Tasks.';
      const expectBlocked = async () => {
        const check = await client.startCheck(project.id);
        expect(check.blocked).toMatchObject({ sentence, holds: "kept_gone", drafts: 1 });
        expect(check.blocked?.sentence.length ?? 0).toBeLessThanOrEqual(100);
        const refused = await client
          .startSession({ agentId: rt.agent.id, projectId: project.id, trigger: "manual" })
          .then(
            () => null,
            (e: unknown) => describeError(e),
          );
        expect(refused).toBe(sentence);
      };
      await expectBlocked();
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, persisted));
      await expectBlocked();
      await rt.store.task.patch(draft.id, { status: "cancelled" } as never);
      const check = await client.startCheck(project.id);
      expect(check.blocked).toMatchObject({ sentence, holds: "kept_gone" });
      expect(check.blocked?.drafts).toBeUndefined();
    } finally {
      await settleSessions(rt);
      await rt.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});

// w8j-start-truth, wave 8 (W8i-ma-donecount, never cut: a count that is not true). On the bench
// the header said "Done: all 4 tasks. 4 pull requests wait for you on the Overview." while the
// Overview's "Waiting for you to merge" listed 3: the fourth had not opened yet (kept on this
// computer while GitHub did not answer; Next said it opens at the next Start). The count sentence
// counted it with the ones that wait for the person's Merge.
describe("w8j-start-truth, wave 8: the header's count is what the Overview lists to merge (W8i-ma-donecount)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id, GET /projects and GET /projects/:id/pull-requests: 3 wait for your Merge, the kept one opens later", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-count-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost,
      },
    );
    try {
      const startAndSettle = async (projectId: string) => {
        const started = await client.startSession({ agentId: rt.agent.id, projectId });
        expect(started.result).toBe("started");
        await settleSessions(rt);
      };
      const site = await youPressMerge(
        rt,
        await client.createProject({
          name: "Club pages",
          goal: "The club's pages",
          repos: ["o/site"],
        }),
      );
      // Three tasks run with GitHub answering: their pull requests open and wait for Merge.
      for (const [title, file] of [
        ["Write the notes page in notes.md", "notes.md"],
        ["Write the menu page in menu.md", "menu.md"],
        ["Write the team page in team.md", "team.md"],
      ] as const)
        await client.createTask(site.id, {
          title,
          outcome: `${file} holds the page`,
          riskTier: 1,
          specialist: "coder",
        });
      await startAndSettle(site.id);
      // The fourth is accepted while GitHub does not answer: its work is kept here.
      await client.createTask(site.id, {
        title: "Write the opening hours in open.md",
        outcome: "open.md holds the hours",
        riskTier: 1,
        specialist: "coder",
      });
      github.off = true;
      await startAndSettle(site.id);
      // GitHub answers again; until the person's next Start the kept one has not opened.
      github.off = false;
      const labels = (await client.tasks(site.id)).map((t) => t.display?.label);
      expect(labels.filter((l) => l === "Accepted · waiting for you to merge")).toHaveLength(3);
      expect(
        labels.filter((l) => l === "Accepted · pull request opens once GitHub answers"),
      ).toHaveLength(1);
      // The Overview's "Waiting for you to merge": the rows it lists with Merge (the three
      // tasks' and Forerunner's docs pull request).
      const listed = (await client.projectPullRequests(site.id)).waiting.filter(
        (pr) => pr.kind !== "cancelled" && pr.kind !== "listed" && pr.kind !== "other",
      );
      expect(listed.map((pr) => pr.title).sort()).toEqual([
        "The project's standard docs",
        "Write the menu page in menu.md",
        "Write the notes page in notes.md",
        "Write the team page in team.md",
      ]);
      // The header counts those, and says the kept one apart (before: "5 pull requests wait for
      // you on the Overview.", the kept one counted with them).
      // w8j-plain-words (W8j-st-docsform): the docs pull request is said apart, as the full form
      // after the Start says it ("4 pull requests and the docs one wait for you to merge.");
      // before: "4 pull requests wait for you; 1 pull request opens later.", the docs one folded
      // into the 4. The kept one has no room left in the line; the Overview's Next names it.
      const header = (await client.project(site.id)).statusLine;
      expect(header).toMatchObject({
        kind: "done",
        text: "Done: all 4 tasks. 3 pull requests and the docs one wait for you.",
        action: { kind: "link", label: "Open Overview", to: `/projects/${site.id}` },
      });
      const count = /(\d+) pull requests? and the docs one wait for you/.exec(
        header?.text ?? "",
      )?.[1];
      expect(Number(count) + 1).toBe(listed.length);
      // Home says the same.
      expect((await client.projects()).find((p) => p.id === site.id)?.statusLine?.text).toBe(
        header?.text,
      );
      // The Start that opens it: now the four tasks' wait, and the Overview lists them.
      await startAndSettle(site.id);
      const after = (await client.projectPullRequests(site.id)).waiting.filter(
        (pr) => pr.kind === "task",
      );
      expect(after).toHaveLength(4);
      expect((await client.project(site.id)).statusLine?.text).toBe(
        "Done: all 4 tasks. 4 pull requests and the docs one wait for you to merge.",
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8j-start-truth, wave 8 (W8i-ma-dialogopens, never cut: a Start that does more than its dialog
// says). On the bench, after a Redo with GitHub back, the dialog said only 'This session runs
// "Write the about page in about.md" (about $0.02).' while the session also opened the kept
// pull request of another task (the header said "1 pull request opens later" and Next said it
// opens at the next Start). The dialog named kept pull requests only when nothing else ran.
describe("w8j-start-truth, wave 8: the Start dialog names the kept pull request the Start opens beside its work (W8i-ma-dialogopens)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id/start-check with a ready task and a kept one: the plan names both, and the Start opens both", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-opens-"));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost,
      },
    );
    try {
      const site = await client.createProject({
        name: "Club pages",
        goal: "The club's pages",
        repos: ["o/site"],
      });
      // A first task runs with GitHub answering: the project's place on GitHub is set up and its
      // pull request opens.
      const notes = await client.createTask(site.id, {
        title: "Write the notes page in notes.md",
        outcome: "notes.md holds the page",
        riskTier: 1,
        specialist: "coder",
      });
      expect((await client.startSession({ agentId: rt.agent.id, projectId: site.id })).result).toBe(
        "started",
      );
      await settleSessions(rt);
      // Accepted while GitHub does not answer: its work is kept here, its pull request waits.
      const kept = await client.createTask(site.id, {
        title: "Write the offline note in offline.md",
        outcome: "offline.md holds the note",
        riskTier: 1,
        specialist: "coder",
      });
      github.off = true;
      expect((await client.startSession({ agentId: rt.agent.id, projectId: site.id })).result).toBe(
        "started",
      );
      await settleSessions(rt);
      github.off = false;
      expect((await client.tasks(site.id)).find((t) => t.id === kept.id)?.display?.label).toBe(
        "Accepted · pull request opens once GitHub answers",
      );
      // GitHub is back and the person makes other work ready.
      const about = await client.createTask(site.id, {
        title: "Write the about page in about.md",
        outcome: "about.md holds the page",
        riskTier: 1,
        specialist: "coder",
      });
      const check = await client.startCheck(site.id);
      expect(check.runnable.map((t) => t.title)).toEqual([about.title]);
      expect(check.pullRequestsWaiting).toEqual([{ taskId: kept.id, title: kept.title }]);
      // The dialog's plan names both (before: only "This session runs ... (about $...).").
      const said = planSentence(check);
      expect(said).toMatch(
        /^This session runs "Write the about page in about\.md" \(about \$\d+\.\d\d\)\. /,
      );
      expect(said).toContain(
        'It also opens the waiting pull request of "Write the offline note in offline.md" if GitHub answers; that costs nothing.',
      );
      // And the Start does what it says: both pull requests open and wait for the person's Merge.
      expect((await client.startSession({ agentId: rt.agent.id, projectId: site.id })).result).toBe(
        "started",
      );
      await settleSessions(rt);
      const waiting = (await client.projectPullRequests(site.id)).waiting
        .filter((pr) => pr.kind === "task")
        .map((pr) => pr.title)
        .sort();
      expect(waiting).toEqual([about.title, kept.title, notes.title].sort());
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * sk-carried-nc (W8j-fxpw-docslag, never cut: a wrong count). Right after a session ended, the
 * header's Done line left the docs pull request out ("5 pull requests wait for you to merge.")
 * and about a minute later said it ("5 pull requests and the docs one wait ..."): the docs count
 * is the last listing's (`docsWaiting`), and nothing listed the pull requests until the
 * Overview's next read. The session's end now reads them again after its docs step, before
 * `session.ended` (`docsSettled`), so the Done line the person reads as the session ends counts
 * the docs pull request. Before: 0 docs pull requests at `session.ended`, and "Done: 1 task. 1
 * pull request waits for you to merge." until something listed them.
 */
describe("sk-carried-nc: the Done line counts the docs pull request as the session ends (W8j-fxpw-docslag)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("at session.ended the docs pull request is counted, and GET /projects/:id says it with no listing read first", async () => {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-sk-docslag-"));
    homes.push(work);
    const bare = join(work, "docslag.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(work, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(work, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const host = new MemoryGitHost("alice");
    const repo = { owner: "o", name: "docslag" };
    await host.createRepo({ ...repo, private: true, cloneUrl: bare });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        gitHost: host,
        tryIt: false,
        env,
        dirs: appDirs({ env }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      },
    );
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({
        name: "Site",
        goal: "A small site",
        repos: ["o/docslag"],
      });
      const title = "Write the about page in about.md";
      await client.createTask(project.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      // What the header counts at the moment the session says it ended, and the header the
      // person's window reads on that event (it reads the project again then).
      const atEnd: { docs: number; header: Promise<string | undefined> }[] = [];
      const onSession = (e: { type?: string; projectId?: string | null }) => {
        if (e.type !== "session.ended" || e.projectId !== project.id) return;
        atEnd.push({
          docs: rt.pullRequests.docsWaiting(project.id),
          header: client.project(project.id).then((p) => p.statusLine?.text),
        });
      };
      rt.events.on("session", onSession);
      try {
        const started = await client.startSession({ agentId, projectId: project.id });
        await eventually(
          async () => (await client.session(started.session?.id ?? "")).status !== "running",
          "the session to end",
          async () =>
            (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
          60_000,
        );
        await settleSessions(rt);
      } finally {
        rt.events.off("session", onSession);
      }
      // The docs pull request is open on GitHub beside the task's.
      const refs = (await host.listPullRequests(repo, { state: "open" })).map((p) => p.head.ref);
      expect(refs).toContain("fr/docs-scaffold");
      expect(refs).toHaveLength(2);
      const header = "Done: 1 task. 1 pull request and the docs one wait for you to merge.";
      expect(atEnd).toHaveLength(1);
      // Before: 0, and the header without the docs pull request.
      expect(atEnd[0]?.docs).toBe(1);
      expect(await atEnd[0]?.header).toBe(header);
      // Read again now, still with no listing of the pull requests: the same line.
      expect((await client.project(project.id)).statusLine?.text).toBe(header);
      expect((await client.projects()).find((p) => p.id === project.id)?.statusLine?.text).toBe(
        header,
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);
});
