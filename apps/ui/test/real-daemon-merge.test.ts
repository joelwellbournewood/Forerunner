// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run, SystemClock } from "@forerunner/platform";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { headMovedSentence } from "@forerunner/runtime/loop/merge";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { ApiError, type DaemonClient } from "../src/api/client.ts";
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
 * Here: Merge in the app (the press, its refusals, a pull request closed or merged
 * on GitHub before it).
 */

describe("the UI client against the real daemon: Merge in the app (merge-in-app, U-028)", () => {
  // The owner's decision of 2026-11-02: "you press Merge" by default, with a one-click Merge in
  // the app that merges in dependency order, merge commits only, through the safe merge step.
  // Before, no daemon route merged: the Overview's list linked each PR to GitHub. Real git on
  // the testenv fake GitHub (its REST API and git smart HTTP) behind the daemon's GitHub client.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let host: FakeGitHost;
  let token = "";
  let work = "";
  const FULL = "alice/app";
  const REPO = { owner: "alice", name: "app" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-merge-"));
    const clock = new SystemClock();
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "app",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# app\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    ({ rt, client } = await composeWithRolePlayer(
      {},
      {
        gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
        vault,
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
        // The cases drive the retry themselves (`retryWaiting`): the watcher's own pass, each minute
        // of this real clock, met one of them on a slow Windows run and held the merge it waited for.
        githostWatch: { enabled: true, pollMs: 86_400_000 },
      },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
    await host?.stop();
  });

  /** A done task with its pull request on the host, as a session leaves it (`from`: what it builds on). */
  async function doneTask(
    projectId: string,
    title: string,
    file: string,
    opts: { from?: string; dependsOn?: string[]; record?: boolean } = {},
  ) {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 1,
      depends_on: opts.dependsOn ?? [],
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "critic accepted",
      author_agent: rt.agent.id,
    });
    const dir = join(work, `wt-${task.id}`);
    const git = new GitOps({ cwd: dir, identity, auth: { token } });
    await git.clone(host.cloneUrl(FULL));
    const branch = `fr/${file.replace(/\W+/g, "-")}`;
    await git.createBranch(branch, opts.from ? `origin/${opts.from}` : "origin/main");
    writeFileSync(join(dir, file), `export const f = "${file}";\n`);
    await git.commitAll(`Add ${file}`);
    await git.push(branch);
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    const pr = await github.createPullRequest(REPO, {
      title,
      body: "",
      head: branch,
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
    if (opts.record !== false)
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: projectId,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
    return { task, pr, branch };
  }

  const hostGit = async (...args: string[]) =>
    (await run(["git", "--git-dir", host.repo(FULL)?.dir ?? "", ...args])).stdout.trim();
  const forced = () => host.events().filter((e) => e.event === "push" && e.payload.forced === true);
  const checkRun = async (
    sha: string,
    status: "in_progress" | "completed",
    conclusion?: string,
  ) => {
    const res = await fetch(`${host.baseUrl}/repos/${FULL}/check-runs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "ci/test",
        head_sha: sha,
        status,
        ...(conclusion ? { conclusion } : {}),
      }),
    });
    expect(res.status).toBe(201);
  };

  it("Merge on the dependent PR of a chain is answered at once and merges both in order, each a merge commit with two parents, no force-push; GET lists none after", async () => {
    const project = await youPressMerge(
      rt,
      await client.createProject({ name: "Chain", goal: "A page", repos: [FULL] }),
    );
    const view0 = await client.projectPullRequests(project.id);
    expect(view0.mode).toEqual({ key: "you", label: "You press Merge" });
    const a = await doneTask(project.id, "Add the page", "page.ts");
    const b = await doneTask(project.id, "Add the footer", "footer.ts", {
      from: a.branch,
      dependsOn: [a.task.id],
    });
    // The task rows say the work is accepted and not in main yet (before: "Done").
    const labels = async () =>
      (await client.tasks(project.id))
        .filter((t) => t.id === a.task.id || t.id === b.task.id)
        .map((t) => t.display?.label);
    expect(await labels()).toEqual([
      "Accepted · waiting for you to merge",
      "Accepted · waiting for you to merge",
    ]);
    const before = await client.projectPullRequests(project.id);
    const rowB = before.waiting.find((w) => w.number === b.pr.number);
    expect(rowB?.merge).toEqual({
      state: "ready",
      canMerge: true,
      sentence: null,
      first: [a.pr.number],
    });
    const answer = await client.mergePullRequest(project.id, b.pr.number);
    expect(answer).toEqual({
      state: "queued",
      sentence: `Merging #${a.pr.number} and #${b.pr.number} in order.`,
      order: [a.pr.number, b.pr.number],
    });
    const states = async () =>
      JSON.stringify(
        (await client.projectPullRequests(project.id)).waiting.map((w) => [
          w.number,
          w.merge?.state,
        ]),
      );
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(b.task.id))?.state === "merged",
      "both pull requests to be merged",
      states,
      30_000,
    );
    expect(
      (await client.projectPullRequests(project.id)).waiting.filter((w) => w.kind === "task"),
    ).toEqual([]);
    expect(await labels()).toEqual(["Merged", "Merged"]);
    expect((await client.task(b.task.id)).task.display?.label).toBe("Merged");
    const recordA = await rt.store.mergeRecord.forTask(a.task.id);
    const recordB = await rt.store.mergeRecord.forTask(b.task.id);
    expect(recordA).toMatchObject({
      state: "merged",
      method: "merge",
      approval: "person",
      approved_by: rt.human.id,
    });
    expect(recordB).toMatchObject({ state: "merged", method: "merge", approval: "person" });
    // In order: A's merge commit is the first parent of B's; each has two parents.
    const parentsOf = async (sha: string) =>
      (await hostGit("rev-list", "--parents", "-n", "1", sha)).split(" ").slice(1);
    expect(await parentsOf(recordA?.merge_sha ?? "")).toEqual([expect.any(String), a.pr.head.sha]);
    expect(await parentsOf(recordB?.merge_sha ?? "")).toEqual([recordA?.merge_sha, b.pr.head.sha]);
    expect(forced()).toEqual([]);
    // The audit rows name the person's click as the approval.
    const rows = (await rt.store.auditLog.list({ tool: "merge_pr" } as never)).filter((r) =>
      r.input_summary.includes(`the person ${rt.human.id}`),
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.allowed)).toBe(true);
  }, 120_000);

  it("a Merge whose checks still run is answered at once and waits on the record; the watcher's retry merges it once they pass, with no session", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Checks",
        goal: "A page",
        repos: [FULL],
      }),
    );
    const c = await doneTask(project.id, "Add the notes", "notes.ts");
    await checkRun(c.pr.head.sha, "in_progress");
    const answer = await client.mergePullRequest(project.id, c.pr.number);
    expect(answer).toMatchObject({ state: "queued", sentence: `Merging #${c.pr.number}.` });
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(c.task.id))?.state === "waiting_checks",
      "the record to wait for its checks",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(c.task.id)),
      30_000,
    );
    const row = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.number === c.pr.number,
    );
    expect(row?.merge).toMatchObject({
      state: "waiting_checks",
      canMerge: false,
      sentence: `#${c.pr.number} merges once GitHub's checks pass.`,
    });
    expect((await client.task(c.task.id)).task.display?.label).toBe(
      "Accepted · merges once GitHub's checks pass",
    );
    await checkRun(c.pr.head.sha, "completed", "success");
    await rt.merge.retryWaiting();
    expect((await rt.store.mergeRecord.forTask(c.task.id))?.state).toBe("merged");
    expect(
      (await client.projectPullRequests(project.id)).waiting.filter((w) => w.kind === "task"),
    ).toEqual([]);
  }, 120_000);

  it("a Merge on a chain whose first PR's checks still run: the one after it says it waits its turn (no row and no task in flight), and both merge in order once the checks pass", async () => {
    // Review (2026-11-08, bench W2 and W4): the dependent said "Merging…" on the Overview and
    // "Accepted · merging" on the Tasks tab for as long as the first one's checks ran (up to a
    // day), and the Overview read the list every 1.5 s all that time.
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Waits",
        goal: "A page",
        repos: [FULL],
      }),
    );
    const a = await doneTask(project.id, "Add the menu", "menu.ts");
    const b = await doneTask(project.id, "Add the menu test", "menu-test.ts", {
      from: a.branch,
      dependsOn: [a.task.id],
    });
    await checkRun(a.pr.head.sha, "in_progress");
    const answer = await client.mergePullRequest(project.id, b.pr.number);
    expect(answer).toMatchObject({ state: "queued", order: [a.pr.number, b.pr.number] });
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(a.task.id))?.state === "waiting_checks",
      "the first record to wait for its checks",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.task.id)),
      30_000,
    );
    await rt.pullRequests.idle();
    const view = await client.projectPullRequests(project.id);
    const rowOf = (n: number) => view.waiting.find((w) => w.number === n)?.merge;
    expect(rowOf(a.pr.number)).toEqual({
      state: "waiting_checks",
      canMerge: false,
      sentence: `#${a.pr.number} merges once GitHub's checks pass.`,
      first: [],
    });
    expect(rowOf(b.pr.number)).toEqual({
      state: "waiting_checks",
      canMerge: false,
      sentence: `#${b.pr.number} merges after #${a.pr.number}, once #${a.pr.number}'s checks pass.`,
      first: [a.pr.number],
    });
    // The Tasks rows say the same, not "merging".
    const displayOf = async (id: string) => (await client.task(id)).task.display;
    expect((await displayOf(a.task.id))?.label).toBe("Accepted · merges once GitHub's checks pass");
    expect(await displayOf(b.task.id)).toMatchObject({
      label: `Accepted · merges after #${a.pr.number}`,
      detail: `#${b.pr.number} merges after #${a.pr.number}, once #${a.pr.number}'s checks pass.`,
    });
    await checkRun(a.pr.head.sha, "completed", "success");
    await rt.merge.retryWaiting();
    const [ra, rb] = [
      await rt.store.mergeRecord.forTask(a.task.id),
      await rt.store.mergeRecord.forTask(b.task.id),
    ];
    expect([ra?.state, rb?.state]).toEqual(["merged", "merged"]);
    expect((await displayOf(b.task.id))?.label).toBe("Merged");
    expect(
      (await client.projectPullRequests(project.id)).waiting.filter((w) => w.kind === "task"),
    ).toEqual([]);
  }, 120_000);

  it("a pull request with no record merges as it is on GitHub now, and the answer says so", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Old",
      goal: "A page",
      repos: [FULL],
    });
    const d = await doneTask(project.id, "Add the about page", "about.ts", { record: false });
    const answer = await client.mergePullRequest(project.id, d.pr.number);
    expect(answer).toEqual({
      state: "queued",
      sentence: `Merging #${d.pr.number} as it is on GitHub now.`,
      order: [d.pr.number],
    });
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(d.task.id))?.state === "merged",
      "the pull request to be merged",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(d.task.id)),
      30_000,
    );
    expect(
      (await client.projectPullRequests(project.id)).waiting.filter((w) => w.kind === "task"),
    ).toEqual([]);
    expect(await rt.store.mergeRecord.forTask(d.task.id)).toMatchObject({
      state: "merged",
      approval: "person",
      reviewed_head_sha: d.pr.head.sha,
    });
  }, 120_000);

  it("a branch rule that needs an approving review: the row says so instead of Merge, the click is refused with the sentence, and nothing merges", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Rules",
      goal: "A page",
      repos: [FULL],
    });
    const e = await doneTask(project.id, "Add the contact page", "contact.ts");
    host.setBranchProtection(FULL, "main", {
      required_pull_request_reviews: { required_approving_review_count: 1 },
      enforce_admins: { enabled: false },
    });
    try {
      const sentence =
        "This repository needs an approving review before merging, and GitHub does not let you approve your own pull request: merge it on GitHub once someone else approved it.";
      const row = (await client.projectPullRequests(project.id)).waiting.find(
        (w) => w.number === e.pr.number,
      );
      expect(row?.merge).toEqual({ state: "blocked", canMerge: false, sentence, first: [] });
      expect(await client.mergePullRequest(project.id, e.pr.number)).toEqual({
        state: "refused",
        sentence,
        order: [],
      });
      expect((await rt.store.mergeRecord.forTask(e.task.id))?.state).toBe("queued");
      const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
      expect((await github.getPullRequest(REPO, e.pr.number)).merged).toBe(false);
    } finally {
      host.setBranchProtection(FULL, "main", null);
    }
  }, 120_000);

  it("Forerunner's docs pull request merges on the click, as it is on GitHub now", async () => {
    // The scaffold's docs pull request of a project on this repository (the first one opened it).
    let project = { id: "" };
    let docs:
      | Awaited<ReturnType<DaemonClient["projectPullRequests"]>>["waiting"][number]
      | undefined;
    for (const p of await client.projects()) {
      docs = (await client.projectPullRequests(p.id)).waiting.find((w) => w.kind === "docs");
      if (docs) {
        project = p;
        break;
      }
    }
    expect(docs?.merge).toEqual({ state: "ready", canMerge: true, sentence: null, first: [] });
    const answer = await client.mergePullRequest(project.id, docs?.number ?? 0);
    expect(answer).toEqual({
      state: "queued",
      sentence: `Merging #${docs?.number} as it is on GitHub now.`,
      order: [docs?.number],
    });
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    await eventually(
      async () => (await github.getPullRequest(REPO, docs?.number ?? 0)).merged,
      "the docs pull request to be merged",
      async () => JSON.stringify((await client.projectPullRequests(project.id)).waiting),
      30_000,
    );
    // A merge commit, with the person's click in the audit row.
    const pr = await github.getPullRequest(REPO, docs?.number ?? 0);
    expect(
      (await hostGit("rev-list", "--parents", "-n", "1", pr.mergeCommitSha ?? "")).split(" "),
    ).toHaveLength(3);
  }, 120_000);

  it("F18 (U-107): Forerunner's own docs pull request that clashes with main says Merge rebuilds it; the press rebuilds it on the current main, keeps the person's doc, and merges it", async () => {
    // A repository of its own, so the scaffold's docs pull request is this project's.
    const NAME = "clash";
    await host.createRepo({
      owner: "alice",
      name: NAME,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# clash\n" },
    });
    const repo = { owner: "alice", name: NAME };
    const project = await pairBeforeTheRule(rt, client, {
      name: "Clash",
      goal: "A page",
      repos: [`alice/${NAME}`],
    });
    const docsRow = async () =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.kind === "docs");
    await eventually(
      async () => (await docsRow()) !== undefined,
      "the scaffold's docs pull request",
      async () => JSON.stringify(await client.projectPullRequests(project.id)),
      30_000,
    );
    const docs = await docsRow();
    const number = docs?.number ?? 0;
    expect(docs?.merge).toEqual({ state: "ready", canMerge: true, sentence: null, first: [] });
    // The person writes one of its docs on main their own way.
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    const pr = await github.getPullRequest(repo, number);
    const added = (
      (await (
        await fetch(`${host.baseUrl}/repos/alice/${NAME}/pulls/${number}/files`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).json()) as { filename: string }[]
    ).map((f) => f.filename);
    const doc = added.find((f) => f.startsWith("docs/") && f.endsWith(".md")) ?? "";
    const other = added.find((f) => f !== doc && f.endsWith(".md")) ?? "";
    expect(doc && other, JSON.stringify({ added, head: pr.head.ref })).toBeTruthy();
    const mine = "# Mine\n\nWritten on main.\n";
    await host.seedCommit(`alice/${NAME}`, { [doc]: mine }, "Write the status my way");
    await host.settle();
    expect((await github.getPullRequest(repo, number)).mergeable).toBe(false);
    // The row says what Merge does, and keeps its Merge.
    expect((await docsRow())?.merge).toEqual({
      state: "ready",
      canMerge: true,
      // F18 round 4: the sentence also says what happens when nothing is left to add.
      sentence: `#${number} clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #${number} if nothing is left to add.`,
      first: [],
    });
    expect(await client.mergePullRequest(project.id, number)).toEqual({
      state: "queued",
      sentence: `Rebuilt #${number} on main; merging it.`,
      order: [number],
    });
    await eventually(
      async () => (await github.getPullRequest(repo, number)).merged,
      "the rebuilt docs pull request to be merged",
      async () => JSON.stringify((await client.projectPullRequests(project.id)).waiting),
      30_000,
    );
    // The person's doc stands on main; the rest of the docs came in.
    expect((await github.getFile(repo, doc, "main"))?.content).toBe(mine);
    expect(await github.getFile(repo, other, "main")).not.toBeNull();
  }, 120_000);

  it("F18 round 4 (U-107): a clashing docs pull request whose docs main already has, all of them, is closed by the press; the UI's client reads the answer as closed, not refused", async () => {
    const NAME = "clash-closed";
    await host.createRepo({
      owner: "alice",
      name: NAME,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# clash\n" },
    });
    const repo = { owner: "alice", name: NAME };
    const project = await pairBeforeTheRule(rt, client, {
      name: "Clash closed",
      goal: "A page",
      repos: [`alice/${NAME}`],
    });
    const docsRow = async () =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.kind === "docs");
    await eventually(
      async () => (await docsRow()) !== undefined,
      "the scaffold's docs pull request",
      async () => JSON.stringify(await client.projectPullRequests(project.id)),
      30_000,
    );
    const number = (await docsRow())?.number ?? 0;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    const pr = await github.getPullRequest(repo, number);
    const added = (
      (await (
        await fetch(`${host.baseUrl}/repos/alice/${NAME}/pulls/${number}/files`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).json()) as { filename: string }[]
    ).map((f) => f.filename);
    // The person puts every doc it adds on main, one of them their own way.
    const copy: Record<string, string> = {};
    for (const f of added) copy[f] = (await github.getFile(repo, f, pr.head.ref))?.content ?? "";
    const doc = added.find((f) => f.startsWith("docs/") && f.endsWith(".md")) ?? "";
    expect(doc, JSON.stringify(added)).toBeTruthy();
    copy[doc] = "# Mine\n\nWritten on main.\n";
    await host.seedCommit(`alice/${NAME}`, copy, "Add the docs by hand");
    await host.settle();
    expect((await github.getPullRequest(repo, number)).mergeable).toBe(false);
    // Before: {"state":"refused","sentence":"Closed #N: main already has everything it added."},
    // which the Overview showed as an error.
    expect(await client.mergePullRequest(project.id, number)).toEqual({
      state: "closed",
      sentence: `Closed #${number}: main already has everything it added.`,
      order: [],
    });
    expect(await github.getPullRequest(repo, number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await docsRow()).toBeUndefined();
  }, 120_000);

  it("F18 round 5 (U-107): GitHub says the clash only at the merge itself and the rebuild leaves nothing to add: the press answers Merging, the pull request is closed, and the UI's client reads it in the view's closed, not as merged", async () => {
    // Its own daemon with no settle waits, so the press's reads see GitHub's "unknown" and only
    // the merge call itself finds the clash (the background's rebuild then closes it).
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    const own = await composeWithRolePlayer(
      {},
      {
        gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() }),
        vault,
        mergeSettleMs: [],
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
      },
    );
    try {
      const NAME = "clash-closed-later";
      await host.createRepo({
        owner: "alice",
        name: NAME,
        private: true,
        defaultBranch: "main",
        initialFiles: { "README.md": "# clash\n" },
      });
      const repo = { owner: "alice", name: NAME };
      const project = await pairBeforeTheRule(own.rt, own.client, {
        name: "Clash closed later",
        goal: "A page",
        repos: [`alice/${NAME}`],
      });
      const docsRow = async () =>
        (await own.client.projectPullRequests(project.id)).waiting.find((w) => w.kind === "docs");
      await eventually(
        async () => (await docsRow()) !== undefined,
        "the scaffold's docs pull request",
        async () => JSON.stringify(await own.client.projectPullRequests(project.id)),
        30_000,
      );
      const number = (await docsRow())?.number ?? 0;
      const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
      const pr = await github.getPullRequest(repo, number);
      const added = (
        (await (
          await fetch(`${host.baseUrl}/repos/alice/${NAME}/pulls/${number}/files`, {
            headers: { authorization: `Bearer ${token}` },
          })
        ).json()) as { filename: string }[]
      ).map((f) => f.filename);
      const copy: Record<string, string> = {};
      for (const f of added) copy[f] = (await github.getFile(repo, f, pr.head.ref))?.content ?? "";
      const doc = added.find((f) => f.startsWith("docs/") && f.endsWith(".md")) ?? "";
      expect(doc, JSON.stringify(added)).toBeTruthy();
      copy[doc] = "# Mine\n\nWritten on main.\n";
      host.ops.lazyMergeability = true;
      host.ops.lazyNullReads = 3;
      await host.seedCommit(`alice/${NAME}`, copy, "Add the docs by hand");
      await host.settle();
      expect(await own.client.mergePullRequest(project.id, number)).toEqual({
        state: "queued",
        sentence: `Merging #${number} as it is on GitHub now.`,
        order: [number],
      });
      await eventually(
        async () => (await github.getPullRequest(repo, number)).state === "closed",
        "the docs pull request to be closed",
        async () => JSON.stringify(await own.client.projectPullRequests(project.id)),
        30_000,
      );
      await own.rt.pullRequests.idle();
      expect((await github.getPullRequest(repo, number)).merged).toBe(false);
      const view = await own.client.projectPullRequests(project.id);
      expect(view.waiting.find((w) => w.number === number)).toBeUndefined();
      expect(view.closed).toEqual([
        { number, sentence: `Closed #${number}: main already has everything it added.` },
      ]);
    } finally {
      host.ops.lazyMergeability = false;
      host.ops.lazyNullReads = 1;
      await own.rt.close();
    }
  }, 120_000);

  it("F18 round 6 (U-107): Merge on a docs pull request whose check still runs: the UI's client reads a row that stays true once the check has passed, and the next Merge merges it", async () => {
    const NAME = "docs-checks";
    await host.createRepo({
      owner: "alice",
      name: NAME,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# checks\n" },
    });
    const repo = { owner: "alice", name: NAME };
    const project = await pairBeforeTheRule(rt, client, {
      name: "Docs checks",
      goal: "A page",
      repos: [`alice/${NAME}`],
    });
    const docsRow = async () =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.kind === "docs");
    await eventually(
      async () => (await docsRow()) !== undefined,
      "the scaffold's docs pull request",
      async () => JSON.stringify(await client.projectPullRequests(project.id)),
      30_000,
    );
    const number = (await docsRow())?.number ?? 0;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    const check = async (state: "pending" | "success") => {
      const sha = (await github.getPullRequest(repo, number)).head.sha;
      const res = await fetch(`${host.baseUrl}/repos/alice/${NAME}/statuses/${sha}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ state, context: "ci/build" }),
      });
      expect(res.status).toBe(201);
    };
    const words = `#${number} was not merged: its checks were still running. Press Merge again once they pass.`;
    await check("pending");
    expect((await client.mergePullRequest(project.id, number)).state).toBe("queued");
    await rt.pullRequests.idle();
    expect((await docsRow())?.merge).toMatchObject({ canMerge: true, sentence: words });
    await check("success");
    expect((await docsRow())?.merge).toMatchObject({ canMerge: true, sentence: words });
    expect((await github.getPullRequest(repo, number)).merged).toBe(false);
    await client.mergePullRequest(project.id, number);
    await rt.pullRequests.idle();
    expect((await github.getPullRequest(repo, number)).merged).toBe(true);
    expect(await docsRow()).toBeUndefined();
  }, 120_000);

  it("the merge mode is a setting per repository project: 'Merge automatically after review' asks a yes and the GET says the mode", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Auto",
        goal: "A page",
        repos: [FULL],
      }),
    );
    const row = (await client.settings()).find(
      (s) => s.key === "project.merge_mode" && s.scopeId === project.id,
    );
    expect(row).toMatchObject({ label: "Who merges accepted work", value: "you" });
    const asked = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "merge_mode", value: "after_review", project: project.id },
        },
      ],
      source: "ui",
    });
    // Automatic merges are a yes first, and the card says what they mean.
    expect(asked.status, JSON.stringify(asked)).toBe("pending");
    expect(JSON.stringify(asked.card)).toContain("Merges show under your GitHub name");
    const yes = await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
    expect(yes.status, JSON.stringify(yes)).toBe("done");
    expect((await client.projectPullRequests(project.id)).mode).toEqual({
      key: "after_review",
      label: "Merge automatically after review",
    });
  }, 120_000);

  it("Merge in the app on Forerunner's docs pull request: Files lists the docs right after, with no watcher poll and no session (merge-in-app with merged-copy)", async () => {
    // A docs pull request has no task, so the merge step's onMerged, which brings the copy along
    // after a task's merge, does not fire for it. Before this wiring (the merge of wave 9), Files
    // showed docs merged with the app's Merge only at the watcher's next poll (a minute by default).
    await host.createRepo({
      owner: "alice",
      name: "inapp",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# inapp\n" },
    });
    const project = await client.createProject({
      name: "In app",
      goal: "Docs merged with the app's Merge",
      repos: ["alice/inapp"],
    });
    const paths = async () => (await client.projectFiles(project.id)).entries.map((e) => e.path);
    expect(await paths()).not.toContain("docs/overview.md");
    const docs = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.kind === "docs",
    );
    expect(docs?.merge).toMatchObject({ canMerge: true });
    const answer = await client.mergePullRequest(project.id, docs?.number ?? 0);
    expect(answer).toMatchObject({ state: "queued", order: [docs?.number] });
    await eventually(
      async () => (await paths()).includes("docs/overview.md"),
      "Files to list the docs merged with the app's Merge",
      async () => JSON.stringify(await paths()),
      15_000,
    );
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    expect(
      (await github.getPullRequest({ owner: "alice", name: "inapp" }, docs?.number ?? 0)).merged,
    ).toBe(true);
    expect(await client.sessions({ projectId: project.id })).toEqual([]);
  }, 120_000);
});

describe("the UI client against the real daemon: leftovers of wave 7, merge side (leftovers7-merge)", () => {
  // A session on a repository behind the memory host (bare repositories, as the bench's
  // stand-in for GitHub serves them), read through the UI's client.
  let rt: RuntimeApp;
  let client: DaemonClient;
  const host = new MemoryGitHost("alice");

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-l7m-"));
    const bare = join(dir, "guides.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(dir, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(dir, "seed", "README.md"), "# guides\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ owner: "o", name: "guides", private: true, cloneUrl: bare });
    ({ rt, client } = await composeWithRolePlayer({}, { gitHost: host }));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("two tasks titled 'Write the guide' created together get two pull requests, each with its own work (R-branch)", async () => {
    const project = await client.createProject({
      name: "Two guides",
      goal: "Two guides with one title",
      repos: ["o/guides"],
    });
    const create = (file: string) =>
      client.createTask(project.id, {
        title: "Write the guide",
        outcome: `${file} is written`,
        riskTier: 1,
        specialist: "coder",
      });
    const first = await create("guide.md");
    const second = await create("notes.md");
    // The cause: both ids start with the same 8 characters (their creation time).
    expect(second.id.slice(0, 8)).toBe(first.id.slice(0, 8));
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    const states = async () =>
      (await client.tasks(project.id))
        .map((t) => `${t.title}=${t.status} (${t.reason}) ${t.prUrl ?? ""}`)
        .join(", ");
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end (at least 10 s of real time)",
      states,
      90_000,
    );
    const a = (await client.task(first.id)).task;
    const b = (await client.task(second.id)).task;
    expect([a.status, b.status], await states()).toEqual(["done", "done"]);
    expect(a.prUrl).toMatch(/^memory:\/\/o\/guides\/pull\/\d+$/);
    expect(b.prUrl).toMatch(/^memory:\/\/o\/guides\/pull\/\d+$/);
    expect(b.prUrl).not.toBe(a.prUrl);
    // The Overview lists both, each under its own task.
    const view = await client.projectPullRequests(project.id);
    const rows = view.waiting.filter((w) => w.kind === "task");
    expect(rows.map((w) => w.taskId).sort()).toEqual([first.id, second.id].sort());
    expect(new Set(rows.map((w) => w.url))).toEqual(new Set([a.prUrl, b.prUrl]));
    expect(new Set(rows.map((w) => w.branch)).size).toBe(2);
  }, 150_000);
});

describe("the UI client against the real daemon: leftovers of wave 7, merge side, on the fake GitHub (leftovers7-merge)", () => {
  // Real git on the testenv fake GitHub (its REST API and git smart HTTP) behind the daemon's
  // GitHub client, as the Merge in the app block above.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let host: FakeGitHost;
  let token = "";
  let work = "";
  const FULL = "alice/l7m";
  const REPO = { owner: "alice", name: "l7m" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-l7m-gh-"));
    const clock = new SystemClock();
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "l7m",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# l7m\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    ({ rt, client } = await composeWithRolePlayer(
      {},
      {
        gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
        vault,
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
        // The cases drive the retry themselves (`retryWaiting`): the watcher's own pass, each minute
        // of this real clock, met one of them on a slow Windows run and held the merge it waited for.
        githostWatch: { enabled: true, pollMs: 86_400_000 },
      },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
    await host?.stop();
  });

  /** A done task with its pull request on the host, as a session leaves it. */
  async function doneTask(
    projectId: string,
    title: string,
    file: string,
    opts: { from?: string; dependsOn?: string[]; record?: boolean; content?: string } = {},
  ) {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 1,
      depends_on: opts.dependsOn ?? [],
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "critic accepted",
      author_agent: rt.agent.id,
    });
    const dir = join(work, `wt-${task.id}`);
    const git = new GitOps({ cwd: dir, identity, auth: { token } });
    await git.clone(host.cloneUrl(FULL));
    const branch = `fr/${file.replace(/\W+/g, "-")}-${task.id.slice(-6).toLowerCase()}`;
    await git.createBranch(branch, opts.from ? `origin/${opts.from}` : "origin/main");
    writeFileSync(join(dir, file), opts.content ?? `export const f = "${file}";\n`);
    await git.commitAll(`Add ${file}`);
    await git.push(branch);
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    const pr = await github.createPullRequest(REPO, {
      title,
      body: "",
      head: branch,
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
    if (opts.record !== false)
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: projectId,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
    return { task, pr, branch };
  }

  const checkRun = async (
    sha: string,
    status: "in_progress" | "completed",
    conclusion?: string,
  ) => {
    const res = await fetch(`${host.baseUrl}/repos/${FULL}/check-runs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "ci/test",
        head_sha: sha,
        status,
        ...(conclusion ? { conclusion } : {}),
      }),
    });
    expect(res.status).toBe(201);
  };
  const setMode = async (projectId: string, mode: "you" | "after_review") => {
    const p = await rt.store.project.mustGet(projectId);
    await rt.store.project.patch(projectId, { settings: { ...p.settings, merge_mode: mode } });
  };

  it("'Merge automatically after review': an accepted task whose merge has not run reads the same on the Tasks tab and the Overview, and neither says it waits for you (R-queuedwords)", async () => {
    const project = await client.createProject({ name: "Auto words", goal: "x", repos: [FULL] });
    await setMode(project.id, "after_review");
    const a = await doneTask(project.id, "Add the queue page", "queue.ts");
    expect((await rt.store.mergeRecord.forTask(a.task.id))?.state).toBe("queued");
    const label = (await client.task(a.task.id)).task.display?.label;
    const row = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.number === a.pr.number,
    );
    expect(row?.merge?.state).toBe("merging");
    expect(label).toBe("Accepted · merging");
    expect(label).not.toMatch(/waiting for you/);
    expect((await client.tasks(project.id)).find((t) => t.id === a.task.id)?.display?.label).toBe(
      "Accepted · merging",
    );
    // "You press Merge": both say it waits for the click.
    await setMode(project.id, "you");
    expect((await client.task(a.task.id)).task.display?.label).toBe(
      "Accepted · waiting for you to merge",
    );
    expect(
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.number === a.pr.number)
        ?.merge,
    ).toMatchObject({ state: "ready", canMerge: true });
  }, 120_000);

  it("a Merge that waited for its checks and merged later by the retry pass is one Update in GET /inbox (R-mergeretry)", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Merged later",
        goal: "x",
        repos: [FULL],
      }),
    );
    const c = await doneTask(project.id, "Add the late notes", "late-notes.ts");
    await checkRun(c.pr.head.sha, "in_progress");
    expect((await client.mergePullRequest(project.id, c.pr.number)).state).toBe("queued");
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(c.task.id))?.state === "waiting_checks",
      "the record to wait for its checks",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(c.task.id)),
      30_000,
    );
    // W14-2 (polish-words): the Update is named by its project.
    const merged = `Merged later: merged #${c.pr.number}, "Add the late notes".`;
    // While the checks run, the retry pass says nothing.
    await rt.merge.retryWaiting();
    expect((await client.inbox(rt.human.id)).messages.map((m) => m.body)).not.toContain(merged);
    await checkRun(c.pr.head.sha, "completed", "success");
    await rt.merge.retryWaiting();
    expect((await rt.store.mergeRecord.forTask(c.task.id))?.state).toBe("merged");
    const bodies = (await client.inbox(rt.human.id)).messages.map((m) => m.body);
    expect(bodies.filter((b) => b === merged)).toHaveLength(1);
  }, 120_000);

  it("switching to automatic merging names the finished work that waits for the person's Merge, and merges it by itself; work with a failed check stays theirs", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, { name: "Switched", goal: "x", repos: [FULL] }),
    );
    const plain = await doneTask(project.id, "Add the opening hours", "hours.ts");
    const failed = await doneTask(project.id, "Add the form", "form.ts");
    const recordOf = (id: string) => rt.store.mergeRecord.forTask(id);
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: new SystemClock() });
    await rt.store.mergeRecord.patch((await recordOf(plain.task.id))?.id ?? "", {
      reviewed_base_sha: await github.getBranchHead(REPO, "main"),
    });
    await checkRun(failed.pr.head.sha, "completed", "failure");
    await rt.merge.retryWaiting();
    await client.mergePullRequest(project.id, failed.pr.number);
    await rt.pullRequests.idle();
    const states = async () =>
      Promise.all([plain, failed].map(async (x) => (await recordOf(x.task.id))?.state));
    expect(await states()).toEqual(["left_to_you", "left_to_you"]);
    const asked = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "merge_mode", value: "after_review", project: project.id },
        },
      ],
      source: "ui",
    });
    expect(asked.readback).toContain(
      `Forerunner merges each task's pull request once the critic accepts it, starting with #${plain.pr.number}, which waits for your Merge. Merges show`,
    );
    await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
    const row = async (id: string) => (await client.task(id)).task.display?.label;
    expect(await row(plain.task.id)).toBe("Accepted · merging");
    await rt.merge.retryWaiting();
    expect(await states()).toEqual(["merged", "left_to_you"]);
    expect(await row(plain.task.id)).toBe("Merged");
  }, 120_000);

  /** Merge on the click and wait until the record says merged. */
  const mergeNow = async (projectId: string, n: number, taskId: string) => {
    expect((await client.mergePullRequest(projectId, n)).state).toBe("queued");
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(taskId))?.state === "merged",
      `#${n} to be merged`,
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(taskId)),
      30_000,
    );
  };

  it("a pull request that builds on a task not accepted yet offers no Merge and says so; after an in-app Merge, Files lists the merged file with no watcher poll (R-testpaths)", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Not yet",
        goal: "x",
        repos: [FULL],
      }),
    );
    const a = await doneTask(project.id, "Add the shelf", "shelf.ts");
    const b = await doneTask(project.id, "Add the shelf label", "shelf-label.ts", {
      from: a.branch,
      dependsOn: [a.task.id],
    });
    // A goes back to review (sent back): B's row cannot merge until A is accepted again.
    await rt.store.task.patch(a.task.id, { status: "in_review" });
    const rowB = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.number === b.pr.number,
    );
    expect(rowB?.merge).toMatchObject({
      state: "blocked",
      canMerge: false,
      sentence: `#${b.pr.number} builds on "Add the shelf", which is not accepted yet: it can merge once that one is.`,
    });
    // Accepted again: the chain merges in the app, and Files has both files at once.
    await rt.store.task.patch(a.task.id, { status: "done" });
    const paths = async () => (await client.projectFiles(project.id)).entries.map((e) => e.path);
    expect(await paths()).not.toContain("shelf-label.ts");
    await mergeNow(project.id, b.pr.number, b.task.id);
    await eventually(
      async () => {
        const now = await paths();
        return now.includes("shelf.ts") && now.includes("shelf-label.ts");
      },
      "Files to list the merged files with no watcher poll (at least 10 s)",
      async () => JSON.stringify(await paths()),
      15_000,
    );
  }, 120_000);

  it("Redo while the task's work is being taken out is refused in words; the take-out stays listed and the task stays as it was (R-pin)", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Taking out",
        goal: "x",
        repos: [FULL],
      }),
    );
    const a = await doneTask(project.id, "Add the old banner", "banner.ts");
    await mergeNow(project.id, a.pr.number, a.task.id);
    const out = await client.takeOutTask(a.task.id);
    expect(out.state).toBe("opened");
    const n = out.number ?? 0;
    const shown = (await client.task(a.task.id)).task;
    expect(shown.display?.takeOut).toMatchObject({ state: "open", number: n });
    const refused = await client
      .taskAction(a.task.id, { action: "redo", version: shown.version })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).message).toContain(
      `"Add the old banner" is being taken out in #${n}: merge or close #${n} first, then redo it.`,
    );
    const after = (await client.task(a.task.id)).task;
    expect(after.status).toBe("done");
    expect(after.display?.takeOut).toMatchObject({ state: "open", number: n });
    const rows = (await client.projectPullRequests(project.id)).waiting;
    expect(rows.find((w) => w.kind === "take_out" && w.number === n)).toBeTruthy();
    // Merged on the click, the take-out is finished: Redo is taken again.
    expect((await client.mergePullRequest(project.id, n)).state).toBe("queued");
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(a.task.id))?.take_out_state === "merged",
      `#${n} to be merged`,
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.task.id)),
      30_000,
    );
    const now = (await client.task(a.task.id)).task;
    const redone = await client.taskAction(a.task.id, { action: "redo", version: now.version });
    expect(redone.status).toBe("ready");
  }, 120_000);
});

// leftovers7-merge2 (ADR 0111 amended): an open task pull request that stopped merging cleanly
// into main after another merge is said once (R-conflict): one card after the watcher's poll,
// none more later, and the Overview offers no Merge that cannot work.
describe("the UI client against the real daemon: leftovers of wave 7, merge side, part 2 (leftovers7-merge2)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let host: FakeGitHost;
  let github: GitHubHost;
  let token = "";
  let work = "";
  const FULL = "alice/l7m2";
  const REPO = { owner: "alice", name: "l7m2" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-l7m2-"));
    const clock = new SystemClock();
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "l7m2",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# l7m2\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    ({ rt, client } = await composeWithRolePlayer(
      {},
      {
        gitHost: github,
        vault,
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
        // W8h-flake-win: the watcher's poll is driven by the case (pollOnce), never by the clock,
        // as in the other describes that poll. Before, its 60 s tick (this clock is real) fell in
        // the conflict case on four Windows runs: the case's pollOnce joined a poll that had read
        // the pull request before the case merged its twin, so the row read left_to_you.
        githostWatch: { enabled: true, pollMs: 86_400_000 },
      },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
    await host?.stop();
  });

  /** A done task with its pull request on the host, as a session leaves it (level 2: it waits). */
  async function doneTask(projectId: string, title: string, file: string, content: string) {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 1,
      depends_on: [],
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "critic accepted",
      author_agent: rt.agent.id,
    });
    const dir = join(work, `wt-${task.id}`);
    const ops = new GitOps({ cwd: dir, identity, auth: { token } });
    await ops.clone(host.cloneUrl(FULL));
    const branch = `fr/${title.toLowerCase().replace(/\W+/g, "-")}-${task.id.slice(-6).toLowerCase()}`;
    await ops.createBranch(branch, "origin/main");
    writeFileSync(join(dir, file), content);
    await ops.commitAll(title);
    await ops.push(branch);
    const pr = await github.createPullRequest(REPO, {
      title,
      body: "",
      head: branch,
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
    const pinned = await rt.store.mergeRecord.pin({
      task_id: task.id,
      project_id: projectId,
      agent_id: rt.agent.id,
      pr_number: pr.number,
      pr_url: pr.htmlUrl,
      reviewed_head_sha: pr.head.sha,
      author_agent: rt.agent.id,
    });
    await rt.store.mergeRecord.move(pinned.id, "left_to_you", {
      sentence: `#${pr.number} waits for you to merge it: press Merge on the Overview.`,
      last_outcome: "not_allowed",
    });
    return { task, pr, branch };
  }

  it("two open pull requests on one file, one merged on GitHub: one conflict card after one poll, none more at the next; the Overview no longer offers Merge on the conflicted row (R-conflict)", async () => {
    const project = await client.createProject({ name: "Two pages", goal: "x", repos: [FULL] });
    const a = await doneTask(project.id, "Write the page", "index.html", "<h1>one</h1>\n");
    const b = await doneTask(project.id, "Write the other page", "index.html", "<h1>two</h1>\n");
    const rowOf = async (n: number) =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.number === n);
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
    });
    await rt.githostWatcher?.pollOnce();
    const cards = async () =>
      (await client.inbox(rt.human.id)).requests.filter(
        (r) => r.taskId === b.task.id && r.status === "open",
      );
    expect(await cards()).toEqual([]);
    // The person merges the first pull request on GitHub's website.
    expect((await github.mergePullRequest(REPO, a.pr.number, { method: "merge" })).merged).toBe(
      true,
    );
    await rt.githostWatcher?.pollOnce();
    const sentence = `#${b.pr.number} conflicts with main: resolve the conflict on GitHub, or redo the task.`;
    const open = await cards();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      title: `"Write the other page" conflicts with main`,
      body: sentence,
    });
    expect(open[0]?.choices?.map((c) => c.label)).toEqual(["Redo", "Leave it open"]);
    // The Overview offers no Merge that cannot work, and says why on the row.
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({
      state: "blocked",
      canMerge: false,
      sentence,
    });
    // The next poll files nothing more.
    await rt.githostWatcher?.pollOnce();
    expect(await cards()).toHaveLength(1);
  }, 120_000);

  it("a copy that cannot follow a merge says so on GET /projects/:id/files, with the reason and the file; it follows again once the change is moved away (R-copystuck)", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Stuck copy",
      goal: "x",
      repos: [FULL],
    });
    // The watcher's read of main brings this computer's copy to it.
    await rt.githostWatcher?.pollOnce();
    const first = await client.projectFiles(project.id);
    const folder = first.folder ?? "";
    expect(first.copy?.updatedAt).toBeTruthy();
    expect(first.copy?.stopped).toBeUndefined();
    // The person edits README.md in the copy; a merge on GitHub then changes README.md too.
    writeFileSync(join(folder, "README.md"), "# my own notes\n");
    await host.seedCommit(FULL, { "README.md": "# l7m2, merged\n" }, "Merge the readme", "main");
    await rt.githostWatcher?.pollOnce();
    const stuck = await client.projectFiles(project.id);
    expect(stuck.copy?.stopped).toEqual({
      reason: "changed",
      files: ["README.md"],
      line: "You changed README.md in this copy, and a merge changed it too: move your change out of the way and the copy follows again.",
    });
    expect(stuck.copy?.updatedAt).toBe(first.copy?.updatedAt);
    // Moved away (put back as it was) with the person's own git, set up as Git for Windows sets
    // it up by default (`core.autocrlf=true`, there in its system config; here in a global one,
    // so every machine runs it so): the next poll brings the copy to what is merged. Before, on
    // Windows, their git wrote the file back with CRLF, the daemon's git (`autocrlf=false`) read
    // that as still changed, and the copy never followed again (Desktop app run 42525106539).
    const windowsGit = join(work, "git-for-windows.gitconfig");
    writeFileSync(windowsGit, "[core]\n\tautocrlf = true\n");
    await run(["git", "-C", folder, "checkout", "--", "README.md"], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: windowsGit },
    });
    await rt.githostWatcher?.pollOnce();
    const after = await client.projectFiles(project.id);
    expect(after.copy?.stopped).toBeUndefined();
    expect(readFileSync(join(folder, "README.md"), "utf8")).toBe("# l7m2, merged\n");
  }, 120_000);

  it("a Merge that waited for its checks and was merged later by the retry pass raises one notification beside its Update (leftovers7-merge2)", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Later merge",
      goal: "x",
      repos: [FULL],
    });
    const c = await doneTask(project.id, "Add the late page", "late.html", "<p>late</p>\n");
    const checkRun = async (status: "in_progress" | "completed", conclusion?: string) => {
      const res = await fetch(`${host.baseUrl}/repos/${FULL}/check-runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "ci/test",
          head_sha: c.pr.head.sha,
          status,
          ...(conclusion ? { conclusion } : {}),
        }),
      });
      expect(res.status).toBe(201);
    };
    await checkRun("in_progress");
    expect((await client.mergePullRequest(project.id, c.pr.number)).state).toBe("queued");
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(c.task.id))?.state === "waiting_checks",
      "the record to wait for its checks (at least 10 s)",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(c.task.id)),
      30_000,
    );
    const merged = () =>
      rt.notifier
        .recent({ humanId: rt.human.id, limit: 200 })
        .filter((r) => r.notification.kind === "pr_merged");
    expect(merged()).toEqual([]);
    await checkRun("completed", "success");
    await rt.merge.retryWaiting();
    expect((await rt.store.mergeRecord.forTask(c.task.id))?.state).toBe("merged");
    await eventually(
      async () => merged().length > 0,
      "the merged-later notification (at least 10 s)",
      async () => JSON.stringify(merged().map((r) => r.notification.title)),
      15_000,
    );
    expect(merged().map((r) => [r.notification.title, r.notification.body])).toEqual([
      [
        `Later merge: merged #${c.pr.number}`,
        '"Add the late page" is merged. Open the project to see it.',
      ],
    ]);
    expect(merged()[0]?.notification.link).toBe(`/projects/${project.id}`);
    // The Update in the Inbox, once.
    const bodies = (await client.inbox(rt.human.id)).messages.map((m) => m.body);
    expect(
      bodies.filter((b) => b === `Later merge: merged #${c.pr.number}, "Add the late page".`),
    ).toHaveLength(1);
    await rt.merge.retryWaiting();
    expect(merged()).toHaveLength(1);
  }, 120_000);

  it("a conflict the person resolves on GitHub with a commit of their own: the row still offers no Merge and says the pull request changed after the review, and the one card says so too (R-conflict fix-up)", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Resolved there",
      goal: "x",
      repos: [FULL],
    });
    const a = await doneTask(project.id, "Write the about page", "about.html", "<h1>one</h1>\n");
    const b = await doneTask(project.id, "Write another about page", "about.html", "<h1>2</h1>\n");
    const rowOf = async (n: number) =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.number === n);
    const cards = async () =>
      (await client.inbox(rt.human.id)).requests.filter(
        (r) => r.taskId === b.task.id && r.status === "open",
      );
    expect((await github.mergePullRequest(REPO, a.pr.number, { method: "merge" })).merged).toBe(
      true,
    );
    await rt.githostWatcher?.pollOnce();
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({ state: "blocked", canMerge: false });
    expect(await cards()).toHaveLength(1);
    // The person resolves it on GitHub, as the notice says (main's version kept on the branch).
    await host.seedCommit(FULL, { "about.html": "<h1>one</h1>\n" }, "Resolve", b.branch);
    expect((await github.getPullRequest(REPO, b.pr.number)).mergeable).toBe(true);
    await rt.githostWatcher?.pollOnce();
    // Before (the review of leftovers7-merge2): the row offered Merge again, and pressing it was
    // refused ("changed after the review") with a second card.
    // W15B-11 (w15-words): where each way out is.
    const moved = `#${b.pr.number} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({
      state: "blocked",
      canMerge: false,
      sentence: moved,
    });
    const open = await cards();
    expect(open.map((r) => ({ title: r.title, body: r.body }))).toEqual([
      {
        // W15B-11 (w15-words): titled by what happened.
        title: '"Write another about page" changed after the review',
        body: moved,
      },
    ]);
    expect(open[0]?.choices?.map((c) => c.label)).toEqual(["Redo", "Leave it open"]);
    expect(open[0]?.details).toEqual([
      "Look at the commits pushed after the review",
      "Merge it yourself on GitHub, or redo the task from its row in Tasks",
    ]);
    await rt.githostWatcher?.pollOnce();
    expect(await cards()).toHaveLength(1);
    expect((await github.getPullRequest(REPO, b.pr.number)).merged).toBe(false);
  }, 120_000);

  it("a conflict that goes away on main leaves the reviewed version as it was: the card closes, the row offers Merge again, and pressing it merges the pull request (R-conflict fix-up)", async () => {
    const project = await pairBeforeTheRule(rt, client, {
      name: "Gone again",
      goal: "x",
      repos: [FULL],
    });
    await host.seedCommit(FULL, { "title.txt": "base\n" }, "Add a title", "main");
    const a = await doneTask(project.id, "Retitle it", "title.txt", "one\n");
    const b = await doneTask(project.id, "Retitle it again", "title.txt", "two\n");
    const rowOf = async (n: number) =>
      (await client.projectPullRequests(project.id)).waiting.find((w) => w.number === n);
    const cards = async () =>
      (await client.inbox(rt.human.id)).requests.filter(
        (r) => r.taskId === b.task.id && r.status === "open",
      );
    expect((await github.mergePullRequest(REPO, a.pr.number, { method: "merge" })).merged).toBe(
      true,
    );
    await rt.githostWatcher?.pollOnce();
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({ state: "blocked", canMerge: false });
    expect(await cards()).toHaveLength(1);
    // Main's title goes back: the reviewed head merges cleanly as it is.
    await host.seedCommit(FULL, { "title.txt": "base\n" }, "Put the title back", "main");
    const pr = await github.getPullRequest(REPO, b.pr.number);
    expect([pr.mergeable, pr.head.sha]).toEqual([true, b.pr.head.sha]);
    await rt.githostWatcher?.pollOnce();
    expect(await cards()).toEqual([]);
    expect((await rowOf(b.pr.number))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence: null,
    });
    // The person presses Merge on the row: it merges.
    await client.mergePullRequest(project.id, b.pr.number);
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(b.task.id))?.state === "merged",
      "the pull request merged after the person's Merge (at least 10 s)",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(b.task.id)),
      30_000,
    );
    expect((await github.getPullRequest(REPO, b.pr.number)).merged).toBe(true);
  }, 120_000);
});

describe("leftovers7-tailmerge, wave 13", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let host: FakeGitHost;
  let github: GitHubHost;
  let token = "";
  let work = "";
  const FULL = "alice/l7tm";
  const REPO = { owner: "alice", name: "l7tm" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-l7tm-"));
    const clock = new SystemClock();
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "l7tm",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# l7tm\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    ({ rt, client } = await composeWithRolePlayer(
      {},
      {
        gitHost: github,
        vault,
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
      },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
    await host?.stop();
  });

  /**
   * A done task with its pull request on the host and its folder where the daemon keeps task
   * folders, as a session leaves it (level 2: it waits for the person's Merge).
   */
  async function doneTask(projectId: string, title: string, file: string, content: string) {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 1,
      depends_on: [],
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "critic accepted",
      author_agent: rt.agent.id,
    });
    const dir = join(rt.dirs.worktrees, task.id);
    const ops = new GitOps({ cwd: dir, identity, auth: { token } });
    await ops.clone(host.cloneUrl(FULL));
    const branch = `fr/${title.toLowerCase().replace(/\W+/g, "-")}-${task.id.slice(-6).toLowerCase()}`;
    await ops.createBranch(branch, "origin/main");
    writeFileSync(join(dir, file), content);
    await ops.commitAll(title);
    await ops.push(branch);
    const pr = await github.createPullRequest(REPO, {
      title,
      body: "",
      head: branch,
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
    const pinned = await rt.store.mergeRecord.pin({
      task_id: task.id,
      project_id: projectId,
      agent_id: rt.agent.id,
      pr_number: pr.number,
      pr_url: pr.htmlUrl,
      reviewed_head_sha: pr.head.sha,
      author_agent: rt.agent.id,
    });
    await rt.store.mergeRecord.move(pinned.id, "left_to_you", {
      sentence: `#${pr.number} waits for you to merge it: press Merge on the Overview.`,
      last_outcome: "not_allowed",
    });
    return { task, pr, branch, dir };
  }

  it("Merge pressed while a rebuild is owed for a task folder holding changes nobody committed: the Overview row and the Tasks row say why it waits and what to do, never 'Merging…', and nothing merges (TM-4)", async () => {
    const project = await client.createProject({ name: "Owed rebuild", goal: "x", repos: [FULL] });
    const a = await doneTask(project.id, "Write the page", "page.html", "<h1>page</h1>\n");
    const b = await doneTask(project.id, "Write the footer", "footer.html", "<p>footer</p>\n");
    // B's branch owes a rebuild for A (A's pull request was closed, say), and B's folder holds a
    // change nobody committed, so the rebuild cannot run (R-owed, as the watcher's sweep marks it).
    expect(await rt.store.mergeRecord.oweRebuild(b.task.id, a.task.id)).toBe(true);
    writeFileSync(join(b.dir, "notes.txt"), "my notes\n");
    // The person presses Merge on B's row: the answer comes at once, the merge waits (R-lock).
    const answer = await client.mergePullRequest(project.id, b.pr.number);
    expect(answer.state).not.toBe("refused");
    // W15-05: the answer says why it waits, never "Merging #N." (live check 2, F4).
    expect(answer.sentence).toBe(
      `#${b.pr.number} waits for changes left in its task's folder: take them out or redo the task.`,
    );
    await eventually(
      async () =>
        (await rt.store.mergeRecord.forTask(b.task.id))?.last_outcome === "owed_folder_changes",
      "the merge step to say the folder's changes hold the merge (at least 10 s)",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(b.task.id)),
      30_000,
    );
    const sentence = `#${b.pr.number} waits for changes left in its task's folder: take them out or redo the task.`;
    // Before: the row read "Merging…" (state queued) with no reason, and the Tasks row
    // "Accepted · merging", for as long as the folder held the change.
    const row = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.number === b.pr.number,
    );
    expect(row?.merge).toMatchObject({ state: "waiting_checks", canMerge: false, sentence });
    const taskRow = (await client.tasks(project.id)).find((t) => t.id === b.task.id);
    expect(taskRow?.display).toMatchObject({
      label: "Accepted · merge waits for you",
      detail: sentence,
    });
    expect((await github.getPullRequest(REPO, b.pr.number)).merged).toBe(false);
  }, 120_000);

  it("Create a repository: Preview files one card, and the No the dialog sends when it is closed leaves nothing open in the Inbox (TM-8)", async () => {
    const project = await client.createProject({ name: "No repo yet", goal: "x" });
    const cards = async () =>
      (await client.inbox(rt.human.id)).requests.filter(
        (r) => r.projectId === project.id && r.status === "open",
      );
    // Preview: exactly the call the project page's dialog makes.
    const preview = await client.executeCommands({
      commands: [{ name: "repo.create", params: { project: project.id, private: true } }],
      wordsUsed: "Create a repository (project page)",
      source: "ui",
      projectId: project.id,
    });
    expect(preview.status).toBe("pending");
    expect(await cards()).toHaveLength(1);
    // The dialog closed with × or Escape answers it No (CreateRepoDialog's finish).
    await client.confirmCommand(preview.pendingId ?? "", { answer: "no" });
    expect(await cards()).toEqual([]);
    expect((await client.project(project.id)).repos).toEqual([]);
  }, 120_000);
});

describe("w15-merge, wave 15", () => {
  it("two projects on one repository (a pair made before the rule): the second never writes into, comments on or lists the first one's scaffold pull request; neither opens a status pull request (w8-status-write); each Overview lists only its own; the same after the daemon starts again (W15-01)", async () => {
    // Live check 2 (forerunner-sandbox, 2026-11-09): a second project's session pushed its
    // status onto `fr/status`, into the first project's open status pull request #5, commented
    // on it, and its Overview listed #5 with Merge.
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-status-"));
    const bare = join(work, "shared.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(work, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(work, "seed", "README.md"), "# shared\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const host = new MemoryGitHost("alice");
    const repo = { owner: "o", name: "w15shared" };
    await host.createRepo({ ...repo, private: true, cloneUrl: bare });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const compose = () =>
      composeWithRolePlayer(
        {},
        {
          gitHost: host,
          tryIt: false,
          env,
          dirs: appDirs({ env }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      );
    const docsRows = async (c: DaemonClient, projectId: string) =>
      (await c.projectPullRequests(projectId)).waiting
        .filter((w) => w.kind === "docs")
        .map((w) => `${w.branch} #${w.number}`);

    let { rt, client } = await compose();
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      // d1109-onerepo-link (OR-13): the second is a pair made before the rule (POST /projects
      // refuses a second project on the repository now).
      const project = async (name: string) => {
        const p = await (name === "Shared A"
          ? client.createProject
          : (b: Parameters<DaemonClient["createProject"]>[0]) => pairBeforeTheRule(rt, client, b))({
          name,
          goal: `${name}'s notes`,
          repos: ["o/w15shared"],
        });
        return p;
      };
      const session = async (projectId: string, title: string) => {
        await client.createTask(projectId, {
          title,
          outcome: `${title} is written`,
          riskTier: 1,
          specialist: "coder",
        });
        const before = (await client.sessions({ projectId })).length;
        const started = await client.startSession({ agentId, projectId });
        expect(started.session?.id).toBeDefined();
        await eventually(
          async () => {
            const all = await client.sessions({ projectId });
            return all.length > before && all.every((s) => s.endedAt);
          },
          `the session of ${title} to end`,
          async () =>
            (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
          60_000,
        );
      };
      const a = await project("Shared A");
      const b = await project("Shared B");
      await session(a.id, "Write the notes in a-notes.md");
      // w8-status-write: no status pull request, whatever an earlier version's setting said.
      expect(await host.listPullRequests(repo, { state: "open", head: "fr/status" })).toEqual([]);
      const [scaffold] = await host.listPullRequests(repo, {
        state: "open",
        head: "fr/docs-scaffold",
      });
      expect(scaffold?.body).toContain(`<!-- forerunner:pr project=${a.id} -->`);
      const scaffoldComments = (await host.listPullRequestComments(repo, scaffold?.number ?? 0))
        .length;

      await session(b.id, "Write the notes in b-notes.md");
      // B wrote no comment on A's pull request and opened no docs or status one.
      expect((await host.listPullRequestComments(repo, scaffold?.number ?? 0)).length).toBe(
        scaffoldComments,
      );
      expect(
        (await host.listPullRequests(repo, { state: "open" }))
          .filter((p) => p.head.ref.startsWith("fr/status") || p.head.ref === "fr/docs-scaffold")
          .map((p) => p.number),
      ).toEqual([scaffold?.number]);
      // Each Overview lists only its own docs pull requests. w8-together (W8a-left-22): B's
      // scaffold opens its own on its own branch (before: none, it stopped at A's).
      expect(await docsRows(client, a.id)).toEqual([`fr/docs-scaffold #${scaffold?.number}`]);
      const bRows = await docsRows(client, b.id);
      expect(bRows.map((r) => r.split(" ")[0])).toEqual(["fr/docs-scaffold-shared-b"]);
      // B's Docs tab does not say its docs wait in A's pull requests.
      for (const d of await client.docs(b.id))
        expect(d.note ?? "", d.path).not.toContain(`waiting in pull request #${scaffold?.number}:`);
      // B's status stayed in the app, and its Docs tab reads it there (the review of the fix:
      // "docs/status.md missing / not written yet" while the app kept it).
      const statusOfB = async () => {
        const row = (await client.docs(b.id)).find((d) => d.path === "docs/status.md");
        expect(row?.exists, row?.note ?? "no status row").toBe(true);
        // w8-status-write: where it is on GitHub, in words (its status issue; a pair made before
        // the one-repository rule writes one each while the repository names neither, the cut
        // line of W8-write-9).
        expect(row?.note).toMatch(/^In the app; also on GitHub: issue #\d+$/);
        const text = (await client.doc(b.id, "docs/status.md")).content;
        expect(text).toContain("Write the notes in b-notes.md");
        expect(text).not.toContain("Write the notes in a-notes.md");
      };
      await rt.statusBoard.settled();
      await statusOfB();

      // The daemon starts again on the same home: the ownership is read from the bodies.
      await rt.close();
      ({ rt, client } = await compose());
      expect(await docsRows(client, a.id)).toEqual([`fr/docs-scaffold #${scaffold?.number}`]);
      expect(await docsRows(client, b.id)).toEqual(bRows);
      await statusOfB();
    } finally {
      await rt.close();
    }
  }, 240_000);

  it("the Tasks row's Redo of a done task with a conflict notice says the card closed and the redo is from main; its Undo, after the daemon starts again, puts the task back to done and the same card back in the Inbox, without the Redo's mark (W15-04 fix-up)", async () => {
    // The review of fix/w15-merge: the Redo withdrew the card outside the move's change, so
    // the Undo put the task back to done and left the notice withdrawn for good (it is said
    // once), with an unused redo mark; and the Redo's line said nothing about the card.
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-redo-"));
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const compose = () =>
      composeWithRolePlayer(
        {},
        {
          gitHost: new MemoryGitHost("alice"),
          tryIt: false,
          env,
          dirs: appDirs({ env }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      );
    let { rt, client } = await compose();
    try {
      const me = (await client.me()).id;
      const agent = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Redo notice", goal: "Two pages" });
      const created = await client.createTask(project.id, {
        title: "Write the other page",
        outcome: "index.html says two",
      });
      const t = await rt.store.task.mustGet(created.id);
      await rt.store.task.restoreStatus(t.id, t.version, "done", "accepted by the critic", {
        agentId: agent,
      });
      await rt.store.task.patch(t.id, { pr_url: "https://github.com/o/app/pull/2" });
      // The conflict notice as the merge step files it (`fileLeftOpenRequest`).
      const sentence =
        "#2 conflicts with main in index.html: resolve the conflict on GitHub, or redo the task.";
      const notice = await rt.store.humanRequest.insert({
        human_id: me,
        project_id: project.id,
        task_id: t.id,
        kind: "decision",
        why: `The critic accepted "Write the other page", but pull request #2 was not merged. ${sentence}`,
        options: ["Redo", "Leave it open"],
        blocking: false,
        risk: "medium",
        change_card: {
          key: "merge:left_open",
          pr_url: "https://github.com/o/app/pull/2",
          status: "conflict",
          notice: "conflict",
          sentence,
        },
      });
      const openIds = async (c: DaemonClient) =>
        (await c.inbox(me)).requests
          .filter((r) => r.taskId === t.id && r.status === "open")
          .map((r) => r.id);
      expect(await openIds(client)).toEqual([notice.id]);
      const sessionsBefore = (await client.sessions({ projectId: project.id })).length;
      const row = (await client.tasks(project.id)).find((x) => x.id === t.id);
      const redo = await client.taskAction(t.id, { version: row?.version ?? 0, action: "redo" });
      expect(redo.status).toBe("ready");
      expect(redo.change?.sentence).toBe(
        'Reopened "Write the other page" to redo it from main. Its card in the Inbox was withdrawn. It runs at your next Start.',
      );
      expect(await openIds(client)).toEqual([]);
      expect((await client.sessions({ projectId: project.id })).length).toBe(sessionsBefore);
      const marked = (await rt.store.humanRequest.get(notice.id))?.change_card as Record<
        string,
        unknown
      >;
      expect(marked).toMatchObject({ outcome: "redone", redo_from_base: true });

      // The daemon starts again on the same home; the Undo is pressed then.
      await rt.close();
      ({ rt, client } = await compose());
      const undone = await client.undoChange(redo.change?.undoToken ?? "");
      expect(undone.sentence).toBe(
        'Undone: the task "Write the other page" is done again; its card is back in the Inbox.',
      );
      expect((await client.tasks(project.id)).find((x) => x.id === t.id)?.status).toBe("done");
      expect(await openIds(client)).toEqual([notice.id]);
      const back = (await rt.store.humanRequest.get(notice.id))?.change_card as Record<
        string,
        unknown
      >;
      expect(back).toMatchObject({ key: "merge:left_open", notice: "conflict", sentence });
      expect([back.outcome, back.redo_from_base, back.applied_at]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    } finally {
      await rt.close();
    }
  }, 240_000);
});

describe("l3-merge, run L3", () => {
  /**
   * A repository project on the fake GitHub, composed as the daemon composes it (the watcher on,
   * polled by the test), on a home the test can compose again (a restart).
   */
  async function repoWorld(
    name: string,
    env: Record<string, string> = {},
    over: Partial<Parameters<typeof composeWithRolePlayer>[1]> = {},
  ) {
    const work = mkdtempSync(join(tmpdir(), `fr-ui-real-l3-${name}-`));
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    const bare = await host.createRepo({
      owner: "alice",
      name,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": `# ${name}\n` },
    });
    const REPO = { owner: "alice", name };
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const compose = async () => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(env, {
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
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
        ...over,
      });
    };
    const mainFiles = async () =>
      (await run(["git", "--git-dir", bare.dir, "ls-tree", "-r", "--name-only", "main"])).stdout;
    return { host, github, REPO, token, compose, work, mainFiles };
  }
  const prOf = (url: string | null | undefined) => Number(/\/pull\/(\d+)/.exec(url ?? "")?.[1]);

  it("L3-github-1, L3-github-2, L3-github-7: A closed on GitHub, Merge pressed on B before any poll: refused with the rebuilt-without sentence, nothing reaches main, one card with a rebuild's Details; B merged on GitHub closes the card ('Closed: #B was merged.'), also after the daemon starts again, and the chat is no longer told it was not merged", async () => {
    const w = await repoWorld("l3lock");
    let { rt, client, chatCalls } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/l3lock"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/club-day.txt after the club file",
        outcome: "kite/club-day.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      const statuses = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const started = await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end (at least 60 s)",
        statuses,
        60_000,
      );
      const taskA = await rt.store.task.mustGet(a.id);
      const taskB = await rt.store.task.mustGet(b.id);
      expect(taskB.status, await statuses()).toBe("done");
      const [prA, prB] = [prOf(taskA.pr_url), prOf(taskB.pr_url)];
      const rowB = (await client.projectPullRequests(project.id)).waiting.find(
        (r) => r.number === prB,
      );
      expect(rowB?.merge?.first).toEqual([prA]);
      // The person closes A on GitHub and presses Merge on B before any poll.
      await w.github.updatePullRequest(w.REPO, prA, { state: "closed" });
      const sentence = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
      // Before (live check 3, G7): {"state":"queued","sentence":"Merging #48.","order":[48]}.
      expect(await client.mergePullRequest(project.id, prB)).toEqual({
        state: "refused",
        sentence,
        order: [],
      });
      await rt.pullRequests.idle();
      await w.host.settle();
      expect((await w.github.getPullRequest(w.REPO, prB)).merged).toBe(false);
      expect(await w.mainFiles()).not.toContain("kite/club.txt");
      const cardsOfB = async () =>
        (await client.inbox(me.id)).requests.filter((r) => r.taskId === b.id);
      const [card] = (await cardsOfB()).filter((r) => r.status === "open");
      expect(card?.title).toBe(
        `"Write kite/club-day.txt after the club file" was rebuilt without pull request #${prA}`,
      );
      expect(card?.body).toBe(sentence);
      expect(card?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
      expect(card?.details).toEqual([
        `Look at #${prB} on GitHub: it no longer holds the changes of #${prA}`,
        "Then press Merge here, or Redo to do the task again from main",
      ]);
      // The person looks at B and merges it on GitHub; the watcher's next poll reads it.
      expect((await w.github.mergePullRequest(w.REPO, prB)).merged).toBe(true);
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      const afterMerge = await cardsOfB();
      expect(afterMerge.filter((r) => r.status === "open")).toEqual([]);
      expect(afterMerge.find((r) => r.id === card?.id)?.outcome).toBe(
        `Closed: #${prB} was merged.`,
      );
      // The daemon starts again on the same home: the card stays closed through polls.
      await rt.close();
      ({ rt, client, chatCalls } = await w.compose());
      await rt.githostWatcher?.pollOnce();
      expect((await cardsOfB()).filter((r) => r.status === "open")).toEqual([]);
      // The chat's facts no longer carry a request that says #B was not merged.
      await client.chat({
        humanId: me.id,
        agentId,
        projectId: project.id,
        projectTab: true,
        text: "what is left to merge?",
        source: "text",
      });
      const told =
        JSON.stringify(chatCalls.at(-1)?.messages ?? []) + (chatCalls.at(-1)?.system ?? "");
      expect(told).not.toContain(`pull request #${prB} was not merged`);
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L3-github-3: Merge on a pull request whose branch got a commit on GitHub is refused at once with the head-moved sentence; nothing is merged, the row offers no Merge, one card says it changed after the review", async () => {
    const w = await repoWorld("l3moved");
    const { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Trips",
          goal: "The trips page",
          repos: ["alice/l3moved"],
        }),
      );
      const t = await client.createTask(project.id, {
        title: 'Link trips page from kite/index.html as "Our trips"',
        outcome: "kite/index.html links the trips page",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end (at least 60 s)",
        async () => `${(await client.tasks(project.id)).map((x) => x.status)}`,
        60_000,
      );
      const task = await rt.store.task.mustGet(t.id);
      const pr = prOf(task.pr_url);
      // Someone pushes a commit to its branch on GitHub.
      const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-l3-push-"));
      try {
        const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${w.token}`).toString("base64")}`;
        await run([
          "git",
          "-c",
          `http.extraheader=${auth}`,
          "clone",
          "-q",
          "--branch",
          task.branch ?? "",
          w.host.cloneUrl("alice/l3moved"),
          dir,
        ]);
        writeFileSync(join(dir, "theirs.txt"), "pushed on GitHub after the review\n");
        const g = (args: string[]) =>
          run([
            "git",
            "-C",
            dir,
            "-c",
            "user.name=Pat",
            "-c",
            "user.email=pat@example.test",
            "-c",
            `http.extraheader=${auth}`,
            ...args,
          ]);
        await g(["add", "theirs.txt"]);
        await g(["commit", "-q", "-m", "Their change"]);
        await g(["push", "-q", "origin", `HEAD:${task.branch}`]);
        await w.host.settle();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      const sentence = headMovedSentence(pr);
      // Before (live check 3, G4): {"state":"queued","sentence":"Merging #40.","order":[40]}.
      expect(await client.mergePullRequest(project.id, pr)).toEqual({
        state: "refused",
        sentence,
        order: [],
      });
      await rt.pullRequests.idle();
      expect((await w.github.getPullRequest(w.REPO, pr)).merged).toBe(false);
      const row = (await client.projectPullRequests(project.id)).waiting.find(
        (r) => r.number === pr,
      );
      expect(row?.merge).toMatchObject({ canMerge: false, sentence });
      const cards = (await client.inbox(me.id)).requests.filter(
        (r) => r.taskId === t.id && r.status === "open",
      );
      expect(cards.map((c) => c.title)).toEqual([
        '"Link trips page from kite/index.html as "Our trips"" changed after the review',
      ]);
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L3-github-10: a cancelled task's pull request still open on GitHub stays listed (GET pull-requests: its own kind, no Merge), the cancel's read-back and Yes line name it, and the chat's file facts name it", async () => {
    // The critic's replies wait a minute: the task stays in review with its pull request open.
    const w = await repoWorld("l3cancel", { FORERUNNER_BENCH_CRITIC_DELAY_MS: "60000" });
    const { rt, client, chatCalls } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({
        name: "Club pages",
        goal: "The club's pages",
        repos: ["alice/l3cancel"],
      });
      const t = await client.createTask(project.id, {
        title: "Write the About page in about.html",
        outcome: "about.html tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const view = async () => (await client.tasks(project.id)).find((x) => x.id === t.id);
      await eventually(
        async () => (await view())?.display?.label === "Being reviewed" && !!(await view())?.prUrl,
        "the task's review to begin with its pull request open (at least 60 s)",
        async () => `${(await view())?.status} ${(await view())?.prUrl}`,
        60_000,
      );
      const pr = prOf((await view())?.prUrl);
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const line = `#${pr} stays open on GitHub: close it there if you do not want it.`;
      expect((await say("skip the About page task")).pendingConfirmation?.readback).toBe(
        `Cancel "Write the About page in about.html"? Drops it. Its review stops now; ${line}`,
      );
      expect((await say("yes")).reply).toBe(
        `Cancelled "Write the About page in about.html": its review stopped; ${line}`,
      );
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end",
        async () => `${(await view())?.status}`,
        30_000,
      );
      expect((await w.github.getPullRequest(w.REPO, pr)).state).toBe("open");
      // Before (live check 3, G5): the Overview listed nothing for it.
      // The project's own docs pull request is listed beside it (kind docs).
      const rows = (await client.projectPullRequests(project.id)).waiting.filter(
        (r) => r.kind !== "docs",
      );
      expect(rows).toEqual([
        expect.objectContaining({
          kind: "cancelled",
          taskId: t.id,
          number: pr,
          merge: {
            state: "blocked",
            canMerge: false,
            sentence: `Its task was cancelled; #${pr} stays open on GitHub: close it there, or reopen the task.`,
            first: [],
          },
        }),
      ]);
      expect((await client.mergePullRequest(project.id, pr)).state).toBe("refused");
      // The chat's '# Your files' names it.
      await say("where are my files?");
      const told =
        JSON.stringify(chatCalls.at(-1)?.messages ?? []) + (chatCalls.at(-1)?.system ?? "");
      expect(told).toContain(
        `Left open on GitHub when their task was cancelled (the person closes them with Close on the Overview or on GitHub, if not wanted): \\"Write the About page in about.html\\" ${(await view())?.prUrl}`,
      );
      // Closed on GitHub: no longer listed.
      await w.github.updatePullRequest(w.REPO, pr, { state: "closed" });
      expect(
        (await client.projectPullRequests(project.id)).waiting.filter((r) => r.kind !== "docs"),
      ).toEqual([]);
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L3-github-3 fix-up: A squash-merged on GitHub, Merge pressed on B before any poll: the press answers 'Merging #B.' and B is merged (rebuilt onto main first), never refused as changed after the review; no card", async () => {
    const w = await repoWorld("l3squash");
    const { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite squash",
          goal: "The club's pages",
          repos: ["alice/l3squash"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/squash.txt with one line",
        outcome: "kite/squash.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/squash-day.txt after the squash file",
        outcome: "kite/squash-day.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      const statuses = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const started = await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end (at least 60 s)",
        statuses,
        60_000,
      );
      const taskA = await rt.store.task.mustGet(a.id);
      const taskB = await rt.store.task.mustGet(b.id);
      expect(taskB.status, await statuses()).toBe("done");
      const [prA, prB] = [prOf(taskA.pr_url), prOf(taskB.pr_url)];
      expect(
        (await client.projectPullRequests(project.id)).waiting.find((r) => r.number === prB)?.merge
          ?.first,
      ).toEqual([prA]);
      // The person squash-merges A on GitHub's website and presses Merge on B before any poll.
      expect((await w.github.mergePullRequest(w.REPO, prA, { method: "squash" })).merged).toBe(
        true,
      );
      // Before (review of fix/l3-merge): {"state":"refused","sentence":"#B changed after the
      // review: look at the new commits, ..."}, and B's row lost its Merge for good.
      expect(await client.mergePullRequest(project.id, prB)).toEqual({
        state: "queued",
        sentence: `Merging #${prB}.`,
        order: [prB],
      });
      await rt.pullRequests.idle();
      await w.host.settle();
      expect((await w.github.getPullRequest(w.REPO, prB)).merged).toBe(true);
      const files = await w.mainFiles();
      expect(files).toContain("kite/squash.txt");
      expect(files).toContain("kite/squash-day.txt");
      const cards = (await client.inbox(me.id)).requests.filter(
        (r) => r.taskId === b.id && r.status === "open",
      );
      expect(cards).toEqual([]);
      expect(
        (await client.projectPullRequests(project.id)).waiting.filter((r) => r.kind === "task"),
      ).toEqual([]);
      const label = (await client.tasks(project.id)).find((t) => t.id === b.id)?.display?.label;
      expect(label).not.toContain("changed after the review");
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("F19: Merge on B of a chain while GitHub keeps answering 'Base branch was modified' after A's merge: A merges, B's Overview row still offers Merge with a true sentence and no card, never 'changed after the review'; the same after the daemon starts again, and the next Merge, once GitHub is done, merges B", async () => {
    // Short waits on GitHub (`mergeSettleMs`): the default is 15 s in all.
    const w = await repoWorld("f19base", {}, { mergeSettleMs: [20, 20] });
    let { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite chain",
          goal: "The club's pages",
          repos: ["alice/f19base"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/page.txt with one line",
        outcome: "kite/page.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/footer.txt after the page",
        outcome: "kite/footer.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      const statuses = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const started = await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end (at least 60 s)",
        statuses,
        60_000,
      );
      const taskA = await rt.store.task.mustGet(a.id);
      const taskB = await rt.store.task.mustGet(b.id);
      expect(taskB.status, await statuses()).toBe("done");
      const [prA, prB] = [prOf(taskA.pr_url), prOf(taskB.pr_url)];
      // GitHub, right after a merge into main, refuses the next merge of each open pull request
      // on main with 405 "Base branch was modified. Review and try the merge again." (the real
      // project, 10 Dec: #67 after #66); here it keeps refusing past every wait.
      w.host.ops.baseModifiedRefusals = 1_000;
      expect(await client.mergePullRequest(project.id, prB)).toEqual({
        state: "queued",
        sentence: `Merging #${prA} and #${prB} in order.`,
        order: [prA, prB],
      });
      await rt.pullRequests.idle();
      await w.host.settle();
      expect((await w.github.getPullRequest(w.REPO, prA)).merged).toBe(true);
      expect((await w.github.getPullRequest(w.REPO, prB)).merged).toBe(false);
      const sentence = `GitHub was still updating #${prB} after a change to main: press Merge on the Overview in a moment.`;
      // What the person reads, before and after the daemon starts again.
      const seen = async () => {
        const row = (await client.projectPullRequests(project.id)).waiting.find(
          (r) => r.number === prB,
        );
        const task = (await client.tasks(project.id)).find((t) => t.id === b.id);
        const cards = (await client.inbox(me.id)).requests.filter(
          (r) => r.taskId === b.id && r.status === "open",
        );
        // Before: '#B changed after the review: look at the new commits, then merge it yourself
        // on GitHub, or redo the task from its row in Tasks.', no Merge, and one Inbox card.
        expect(JSON.stringify({ row, task, cards })).not.toMatch(/changed after the review/);
        expect(row?.merge).toMatchObject({ state: "left_to_you", canMerge: true, sentence });
        expect(task?.display).toMatchObject({
          label: "Accepted · waiting for you to merge",
          detail: sentence,
        });
        expect(cards).toEqual([]);
      };
      await seen();
      await rt.close();
      ({ rt, client } = await w.compose());
      await seen();
      // GitHub is done: the next Merge merges B.
      w.host.ops.baseModifiedRefusals = 0;
      expect(await client.mergePullRequest(project.id, prB)).toEqual({
        state: "queued",
        sentence: `Merging #${prB}.`,
        order: [prB],
      });
      await rt.pullRequests.idle();
      await w.host.settle();
      expect((await w.github.getPullRequest(w.REPO, prB)).merged).toBe(true);
      expect(await w.mainFiles()).toContain("kite/footer.txt");
      expect((await client.tasks(project.id)).find((t) => t.id === b.id)?.display?.label).toBe(
        "Merged",
      );
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);
});

describe("l4-github-merge, run L4", () => {
  /** A repository project on the fake GitHub, the watcher polled by the test, recomposable. */
  async function repoWorld(
    name: string,
    over: Partial<Parameters<typeof composeWithRolePlayer>[1]> = {},
  ) {
    const work = mkdtempSync(join(tmpdir(), `fr-ui-real-l4m-${name}-`));
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    await host.createRepo({
      owner: "alice",
      name,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": `# ${name}\n` },
    });
    const REPO = { owner: "alice", name };
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const compose = async () => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(
        {},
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
            timezone: "UTC",
            githubApiBase: host.baseUrl,
            anthropicApiBase: "http://an.test",
            repos: [],
            credentials: { github: true, anthropic: false, anthropicSubscription: false },
            stateUrl: `sqlite:${join(home, "state.sqlite")}`,
          },
          ...over,
        },
      );
    };
    return { host, github, REPO, token, compose, work };
  }
  const prOf = (url: string | null | undefined) => Number(/\/pull\/(\d+)/.exec(url ?? "")?.[1]);
  async function runSession(client: DaemonClient, projectId: string) {
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId });
    await eventually(
      async () => (await client.session(started.session?.id ?? "")).status !== "running",
      "the session to end (at least 60 s)",
      async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
      60_000,
    );
  }

  it("L4-github-112, L4-github-117: A closed and B merged on GitHub: the Inbox card says A reached main through #B with Take this work out and Keep it, the Tasks row reads merged through #B, Keep it answers it; a 'changed after the review' card closes with 'Closed: #N was closed on GitHub.' once its pull request is closed there, also after the daemon starts again", async () => {
    const w = await repoWorld("l4through");
    let { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/l4through"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/club-day.txt after the club file",
        outcome: "kite/club-day.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      const c = await client.createTask(project.id, {
        title: "Write kite/rules.txt with the rules",
        outcome: "kite/rules.txt lists the rules",
        riskTier: 1,
        specialist: "coder",
        // After B, so that B's merge on GitHub does not hold it too (ADR 0130).
        dependsOn: [b.id],
      });
      await runSession(client, project.id);
      const [prA, prB, prC] = [
        prOf((await rt.store.task.mustGet(a.id)).pr_url),
        prOf((await rt.store.task.mustGet(b.id)).pr_url),
        prOf((await rt.store.task.mustGet(c.id)).pr_url),
      ];
      // A is closed on GitHub and B, which holds A's change, is merged there; one poll.
      await w.github.updatePullRequest(w.REPO, prA, { state: "closed" });
      expect((await w.github.mergePullRequest(w.REPO, prB)).merged).toBe(true);
      await w.host.settle();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      const sentence = `#${prA} was closed, but its change reached main through #${prB}.`;
      const cardOf = async () =>
        (await client.inbox(me.id)).requests.filter((r) => r.taskId === a.id);
      const [card] = (await cardOf()).filter((r) => r.status === "open");
      expect(card?.title).toBe(
        `"Write kite/club.txt with one line" reached main through pull request #${prB}`,
      );
      expect(card?.body).toBe(sentence);
      expect(card?.choices?.map((x) => x.label)).toEqual(["Take this work out", "Keep it"]);
      const rowA = (await client.tasks(project.id)).find((t) => t.id === a.id);
      expect(rowA?.display?.label).toBe(`Merged through #${prB}`);
      // Nothing was written to GitHub: A stays closed, no take-out pull request opened.
      expect((await w.github.getPullRequest(w.REPO, prA)).state).toBe("closed");
      const open = await w.github.listPullRequests(w.REPO, { state: "open" });
      expect(open.map((p) => p.number)).toContain(prC);
      expect(open.filter((p) => p.title.startsWith("Take out:"))).toEqual([]);
      expect(open.map((p) => p.number)).not.toContain(prA);
      // Keep it, with the option string the Inbox shows.
      const keep = card?.choices?.find((x) => x.label === "Keep it")?.label ?? "";
      await client.answerRequest(card?.id ?? "", { version: card?.version ?? 0, answer: keep });
      await rt.syncApprovals();
      expect((await cardOf()).find((r) => r.id === card?.id)?.outcome).toBe(
        `Kept: the change of #${prA} stays on main.`,
      );
      // C: a commit pushed to its branch on GitHub; Merge pressed: refused at once, one card.
      const branchC = (await rt.store.task.mustGet(c.id)).branch ?? "";
      const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-l4m-push-"));
      try {
        const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${w.token}`).toString("base64")}`;
        const g = (args: string[]) =>
          run([
            "git",
            "-C",
            dir,
            "-c",
            "user.name=Pat",
            "-c",
            "user.email=pat@example.test",
            "-c",
            `http.extraheader=${auth}`,
            ...args,
          ]);
        await run([
          "git",
          "-c",
          `http.extraheader=${auth}`,
          "clone",
          "-q",
          "--branch",
          branchC,
          w.host.cloneUrl("alice/l4through"),
          dir,
        ]);
        writeFileSync(join(dir, "theirs.txt"), "pushed on GitHub after the review\n");
        await g(["add", "theirs.txt"]);
        await g(["commit", "-q", "-m", "Add theirs.txt"]);
        // GitHub's pull request follows the push a moment late (L4-creds-22).
        w.host.ops.pullHeadLag = 5;
        await g(["push", "-q", "origin", `HEAD:${branchC}`]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      const moved = `#${prC} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
      // Before: {"state":"queued","sentence":"Merging #3.","order":[3]}, refused later.
      expect(await client.mergePullRequest(project.id, prC)).toEqual({
        state: "refused",
        sentence: moved,
        order: [],
      });
      w.host.ops.pullHeadLag = 0;
      await rt.pullRequests.idle();
      const cardsOfC = async () =>
        (await client.inbox(me.id)).requests.filter((r) => r.taskId === c.id);
      const [movedCard] = (await cardsOfC()).filter((r) => r.status === "open");
      expect(movedCard?.title).toBe(
        '"Write kite/rules.txt with the rules" changed after the review',
      );
      // The person closes C on GitHub; the next poll closes the card.
      await w.github.updatePullRequest(w.REPO, prC, { state: "closed" });
      await rt.githostWatcher?.pollOnce();
      expect((await cardsOfC()).filter((r) => r.status === "open")).toEqual([]);
      expect((await cardsOfC()).find((r) => r.id === movedCard?.id)?.outcome).toBe(
        `Closed: #${prC} was closed on GitHub.`,
      );
      await rt.close();
      ({ rt, client } = await w.compose());
      await rt.githostWatcher?.pollOnce();
      expect((await cardsOfC()).filter((r) => r.status === "open")).toEqual([]);
      expect((await client.tasks(project.id)).find((t) => t.id === a.id)?.display?.label).toBe(
        `Merged through #${prB}`,
      );
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L4-github-118: a check that failed on GitHub after Forerunner's last look: Merge answers the refusal at once, nothing merges; L4-chat-110: a cancelled task's pull request closed on GitHub reads 'Closed without merging' in what the chat model is told", async () => {
    const w = await repoWorld("l4checks");
    const { rt, client, chatCalls } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Trips",
          goal: "The trips pages",
          repos: ["alice/l4checks"],
        }),
      );
      const t = await client.createTask(project.id, {
        title: "Write trips/index.txt with the trips",
        outcome: "trips/index.txt lists the trips",
        riskTier: 1,
        specialist: "coder",
      });
      const u = await client.createTask(project.id, {
        title: "Write trips/old.txt with the old trips",
        outcome: "trips/old.txt lists the old trips",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, project.id);
      const task = await rt.store.task.mustGet(t.id);
      const pr = prOf(task.pr_url);
      const reviewed = (await rt.store.mergeRecord.forTask(t.id))?.reviewed_head_sha ?? "";
      await w.host.settle();
      const res = await fetch(`${w.host.baseUrl}/repos/alice/l4checks/check-runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${w.token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "ci/test",
          head_sha: reviewed,
          status: "completed",
          conclusion: "failure",
        }),
      });
      expect(res.ok).toBe(true);
      const sentence = `A check failed on #${pr} (ci/test): fix it, or merge it on GitHub.`;
      expect(await client.mergePullRequest(project.id, pr)).toEqual({
        state: "refused",
        sentence,
        order: [],
      });
      await rt.pullRequests.idle();
      expect((await w.github.getPullRequest(w.REPO, pr)).merged).toBe(false);
      const row = (await client.projectPullRequests(project.id)).waiting.find(
        (r) => r.number === pr,
      );
      expect(row?.merge).toMatchObject({ canMerge: false, sentence });
      // U is redone and cancelled (its pull request stays open on GitHub), then closed there.
      let urow = await rt.store.task.mustGet(u.id);
      await rt.store.task.reopen(u.id, urow.version, "ready", "Redo asked by you", {
        agentId,
      });
      urow = await rt.store.task.mustGet(u.id);
      await rt.store.task.transition(u.id, urow.version, "cancelled", "you cancelled it", {
        agentId,
      });
      await w.github.updatePullRequest(w.REPO, prOf(urow.pr_url), { state: "closed" });
      await rt.githostWatcher?.pollOnce();
      await client.chat({
        humanId: me.id,
        agentId,
        projectId: project.id,
        projectTab: true,
        text: "what happened to the old trips pull request?",
        source: "text",
      });
      const told =
        JSON.stringify(chatCalls.at(-1)?.messages ?? []) + (chatCalls.at(-1)?.system ?? "");
      // Before: "Left open on GitHub when their task was cancelled ...".
      expect(told).toContain(
        `Closed without merging: \\"Write trips/old.txt with the old trips\\" ${urow.pr_url}`,
      );
      expect(told).not.toContain("Left open on GitHub when their task was cancelled");
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L4-github-113, -114, -115, -116, -125, L4-creds-28: Make one project of two on one repository: the dialog names the status issue's switch and counts a pull request closed on GitHub as not open; after the join no status pull request is listed (w8-status-write: none is opened), Costs reads the moved task's own run, and the closed project's page has no docs-clone folder and says where its tasks went; the same after the daemon starts again", async () => {
    const w = await repoWorld("l4join");
    let { rt, client } = await w.compose();
    try {
      const statusOff = async (projectId: string) => {
        const off = await client.executeCommands({
          commands: [
            {
              name: "settings.set",
              params: { key: "status_issue", value: false, project: projectId },
            },
          ],
          source: "ui",
        });
        expect(off.status).toBe("done");
      };
      const kite = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "Kites",
          repos: ["alice/l4join"],
        }),
      );
      const first = await client.createTask(kite.id, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const second = await client.createTask(kite.id, {
        title: "Write kite/rules.txt with the rules",
        outcome: "kite/rules.txt lists the rules",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, kite.id);
      const site = await pairBeforeTheRule(rt, client, {
        name: "Site",
        goal: "A site",
        repos: ["alice/l4join"],
      });
      // w8-status-write: no status pull request was opened; Kite club's switch is turned off,
      // so the two projects' settings differ.
      expect(await w.github.listPullRequests(w.REPO, { state: "all", head: "fr/status" })).toEqual(
        [],
      );
      await statusOff(kite.id);
      // One of Kite club's pull requests is closed on GitHub without a merge; one poll.
      const closedPr = prOf((await rt.store.task.mustGet(first.id)).pr_url);
      await w.github.updatePullRequest(w.REPO, closedPr, { state: "closed" });
      await rt.githostWatcher?.pollOnce();
      expect((await client.tasks(kite.id)).find((t) => t.id === first.id)?.display?.label).toBe(
        "Accepted · pull request closed",
      );
      // Its last result offered a task as ready to continue (as a session leaves it).
      const kiteRow = await rt.store.project.mustGet(kite.id);
      const cache = kiteRow.summary_cache as { last_session?: { summary: string } };
      if (cache.last_session)
        await rt.store.project.patch(kite.id, {
          summary_cache: {
            ...kiteRow.summary_cache,
            last_session: {
              ...cache.last_session,
              summary: `Done: 2 tasks. "Write the notes in notes.md" is ready to continue.`,
            },
          },
        });
      const preview = await client.joinPreview(site.id, [kite.id]);
      const kiteLines = preview.projects.find((p) => p.id === kite.id)?.lines ?? [];
      // Before: "2 open pull requests" (the closed one counted).
      expect(kiteLines).toContain("2 tasks done");
      expect(kiteLines).toContain("1 open pull request");
      // w8-shared-repo (W8b-left-25): where the status is ("Status issue: Off"/"On" before).
      expect(kiteLines).toContain("Status: in the app");
      expect(preview.projects.find((p) => p.id === site.id)?.lines).toContain(
        "Status: the status issue on GitHub",
      );
      // Before: [] (four settings only).
      expect(preview.ifKept[site.id]?.settings).toContain(
        'Status issue: the setting of "Site" applies to the moved work: on.',
      );
      const joined = await client.executeCommands({
        commands: [{ name: "project.join", params: { keep: site.id, close: [kite.id] } }],
        wordsUsed: "Make one project (Overview)",
        source: "ui",
        projectId: site.id,
        confirm: "tap",
      });
      expect(joined.status).toBe("done");
      const check = async (c: DaemonClient) => {
        // w8-status-write: no status pull request is listed (none was opened).
        expect(
          (await c.projectPullRequests(site.id)).waiting.filter((r) => r.branch === "fr/status"),
        ).toEqual([]);
        // L4-github-116: the moved task's own run and its accept (before: the ledger rows).
        const costs = await c.costs({ projectId: site.id });
        const moved = costs.byTask.find((b) => b.key === second.id);
        expect(moved).toMatchObject({ runs: 1, accepted: 1, tries: 1 });
        // L4-github-115: the closed project's page has no folder of its own.
        const card = await c.project(kite.id);
        expect(card.folder ?? null).toBeNull();
        expect(card.joinedInto?.name).toBe("Site");
        // L4-github-125: its last result says where its tasks went, and offers none as ready.
        const summary = await c.projectSummary(kite.id);
        expect(summary.lastSession?.summary).not.toContain("ready to continue");
        expect(summary.lastSession?.since).toContain('Its tasks went on in "Site".');
      };
      await check(client);
      await rt.close();
      ({ rt, client } = await w.compose());
      await check(client);
    } finally {
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("fixup-l4-github-merge (L4-github-124 (a)): A closed on GitHub, Merge pressed on B before any poll: the press is refused as L3-github-1 says, and A's Tasks row reads its pull request closed right after the press, with no poll; also after the daemon starts again", async () => {
    const w = await repoWorld("l4press");
    let { rt, client } = await w.compose();
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/l4press"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/club-day.txt after the club file",
        outcome: "kite/club-day.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      await runSession(client, project.id);
      const [prA, prB] = [
        prOf((await rt.store.task.mustGet(a.id)).pr_url),
        prOf((await rt.store.task.mustGet(b.id)).pr_url),
      ];
      const rowOfA = async (c: DaemonClient) =>
        (await c.tasks(project.id)).find((t) => t.id === a.id)?.display;
      expect((await rowOfA(client))?.label).toBe("Accepted · waiting for you to merge");
      // The person closes A on GitHub and presses Merge on B on the Overview before any poll.
      await w.github.updatePullRequest(w.REPO, prA, { state: "closed" });
      expect(await client.mergePullRequest(project.id, prB)).toEqual({
        state: "refused",
        sentence: `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`,
        order: [],
      });
      await rt.pullRequests.idle();
      await w.host.settle();
      // Before: "Accepted · waiting for you to merge" until the watcher's next poll.
      const closed = {
        label: "Accepted · pull request closed",
        detail: `#${prA} was closed without merging.`,
      };
      expect(await rowOfA(client)).toMatchObject(closed);
      // Nothing was written to GitHub for A, and nothing reached main.
      expect(await w.github.getPullRequest(w.REPO, prA)).toMatchObject({
        state: "closed",
        merged: false,
      });
      expect((await w.github.getPullRequest(w.REPO, prB)).merged).toBe(false);
      // The daemon starts again on the same home; its first poll keeps the row.
      await rt.close();
      ({ rt, client } = await w.compose());
      expect(await rowOfA(client)).toMatchObject(closed);
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      expect(await rowOfA(client)).toMatchObject(closed);
    } finally {
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 240_000);

  it("U-105 (F15): Forerunner's docs pull request merged with the app's Merge is in what the chat is told: waiting before, merged with its day right after and after the daemon starts again; the header stops counting it at once; the task's pull request still waits", async () => {
    // The owner's run of 10 Dec 2026: the docs pull request #65 was merged with the app's Merge,
    // and two minutes later the chat said "Nothing has been merged yet today": its facts named
    // only the tasks' pull requests (from their merge records); the docs one has none.
    const w = await repoWorld("u105docs");
    let { rt, client, chatCalls } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's season pages",
          repos: ["alice/u105docs"],
        }),
      );
      const t = await client.createTask(project.id, {
        title: "Write kite/season.txt with the club days",
        outcome: "kite/season.txt lists the club days",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, project.id);
      const taskPr = (await rt.store.task.mustGet(t.id)).pr_url ?? "";
      expect(taskPr).toMatch(/\/pull\/\d+$/);
      const docs = (await client.projectPullRequests(project.id)).waiting.find(
        (r) => r.kind === "docs",
      );
      expect(docs?.merge?.canMerge).toBe(true);
      const docsUrl = docs?.url ?? "";
      const header = async () => (await client.project(project.id)).statusLine?.text ?? "";
      expect(await header()).toContain("1 pull request and the docs one wait for you to merge");
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const told = () =>
        JSON.stringify(chatCalls.at(-1)?.messages ?? []) + (chatCalls.at(-1)?.system ?? "");
      const ASK = "Which pull requests did we merge earlier today, and which are still waiting?";
      await say(ASK);
      // Before: the header counted the docs pull request and the chat's facts never named it.
      expect(told()).toContain(
        `Waiting for your Merge (the project's docs, no task): \\"The project's standard docs\\" ${docsUrl}: press Merge on the Overview.`,
      );
      expect(told()).toContain(
        `Waiting for your Merge: \\"Write kite/season.txt with the club days\\"`,
      );
      // The person merges it with the app's Merge.
      expect((await client.mergePullRequest(project.id, docs?.number ?? 0)).state).toBe("queued");
      await rt.pullRequests.idle();
      expect((await w.github.getPullRequest(w.REPO, docs?.number ?? 0)).merged).toBe(true);
      // The header, read with no new listing: the docs one no longer waits.
      expect(await header()).toContain("1 pull request waits for you to merge");
      expect(await header()).not.toContain("docs");
      const merged = `Merged (the project's docs, no task): \\"The project's standard docs\\" ${docsUrl}, merged 5 Mar`;
      await say(ASK);
      // Before: nothing in the facts said it was merged ("Nothing has been merged yet today").
      expect(told()).toContain(merged);
      expect(told()).not.toContain(`Waiting for your Merge (the project's docs`);
      expect(told()).toContain(
        `Waiting for your Merge: \\"Write kite/season.txt with the club days\\"`,
      );
      // The files lookup (files_list), written by the app, says it too.
      const toolSaid = () =>
        JSON.stringify(
          (chatCalls.at(-1)?.messages ?? []).filter(
            (m) => m.role === "user" && typeof m.content !== "string",
          ),
        );
      await say("tool: files_list {}");
      expect(toolSaid()).toContain("record:files");
      expect(toolSaid()).toContain(merged);
      // The daemon starts again on the same home: still told, with no listing first.
      await rt.close();
      ({ rt, client, chatCalls } = await w.compose());
      await say(ASK);
      expect(told()).toContain(merged);
      expect(told()).not.toContain(`Waiting for your Merge (the project's docs`);
      expect(await header()).not.toContain("docs");
    } finally {
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 240_000);

  // The join of U-105 and U-107 (2026-12-14): the chat is told every pull request merged with
  // Merge (U-105, from what the header reads), and the merging group's Merge now closes
  // Forerunner's own docs pull request when main already has everything it added (U-107, F18),
  // at the press itself or in its background after GitHub found the clash only at the merge.
  for (const when of ["at the press", "in the press's background"] as const)
    it(`U-105 with U-107: a docs pull request the app's Merge closed ${when} is never in what the chat is told as merged; the header and the chat agree before the Overview lists again, after it, and after the daemon starts again`, async () => {
      const name = when === "at the press" ? "u107closednow" : "u107closedlater";
      // No settle waits: with GitHub's answer "unknown" to every read before the merge, only the
      // merge call finds the clash, and the press's background closes it (round 5).
      const w = await repoWorld(name, { mergeSettleMs: [] });
      let { rt, client, chatCalls } = await w.compose();
      try {
        const me = await client.me();
        const agentId = (await client.agents())[0]?.id ?? "";
        const project = await youPressMerge(
          rt,
          await client.createProject({
            name: "Kite club",
            goal: "The club's season pages",
            repos: [`alice/${name}`],
          }),
        );
        await client.createTask(project.id, {
          title: "Write kite/season.txt with the club days",
          outcome: "kite/season.txt lists the club days",
          riskTier: 1,
          specialist: "coder",
        });
        await runSession(client, project.id);
        const docs = (await client.projectPullRequests(project.id)).waiting.find(
          (r) => r.kind === "docs",
        );
        expect(docs?.merge?.canMerge).toBe(true);
        const number = docs?.number ?? 0;
        const docsUrl = docs?.url ?? "";
        const header = async () => (await client.project(project.id)).statusLine?.text ?? "";
        expect(await header()).toContain("1 pull request and the docs one wait for you to merge");
        const say = (text: string) =>
          client.chat({
            humanId: me.id,
            agentId,
            projectId: project.id,
            projectTab: true,
            text,
            source: "text",
          });
        const told = () =>
          JSON.stringify(chatCalls.at(-1)?.messages ?? []) + (chatCalls.at(-1)?.system ?? "");
        const ASK = "Which pull requests did we merge earlier today, and which are still waiting?";
        const DOCS_WAITING = "Waiting for your Merge (the project's docs";
        const DOCS_MERGED = "Merged (the project's docs";
        const TASK_WAITING = `Waiting for your Merge: \\"Write kite/season.txt with the club days\\"`;
        /** The header counts the docs pull request exactly when the chat is told it waits. */
        const agree = async () => {
          const counted = /\bdocs (one|ones|pull requests?)\b/.test(await header());
          await say(ASK);
          expect(told().includes(DOCS_WAITING), await header()).toBe(counted);
          expect(told()).not.toContain(DOCS_MERGED);
          expect(told()).toContain(TASK_WAITING);
          return counted;
        };
        expect(await agree()).toBe(true);
        expect(told()).toContain(
          `${DOCS_WAITING}, no task): \\"The project's standard docs\\" ${docsUrl}: press Merge on the Overview.`,
        );
        // The person puts every doc the docs pull request adds on main, one of them their own way.
        const pr = await w.github.getPullRequest(w.REPO, number);
        const added = (
          (await (
            await fetch(`${w.host.baseUrl}/repos/alice/${name}/pulls/${number}/files`, {
              headers: { authorization: `Bearer ${w.token}` },
            })
          ).json()) as { filename: string }[]
        ).map((f) => f.filename);
        const copy: Record<string, string> = {};
        for (const f of added)
          copy[f] = (await w.github.getFile(w.REPO, f, pr.head.ref))?.content ?? "";
        const doc = added.find((f) => f.startsWith("docs/") && f.endsWith(".md")) ?? "";
        expect(doc, JSON.stringify(added)).toBeTruthy();
        copy[doc] = "# Mine\n\nWritten on main.\n";
        const CLOSED = `Closed #${number}: main already has everything it added.`;
        try {
          if (when === "in the press's background") {
            w.host.ops.lazyMergeability = true;
            w.host.ops.lazyNullReads = 3;
          }
          await w.host.seedCommit(`alice/${name}`, copy, "Add the docs by hand");
          await w.host.settle();
          const answer = await client.mergePullRequest(project.id, number);
          if (when === "at the press")
            expect(answer).toEqual({ state: "closed", sentence: CLOSED, order: [] });
          else
            expect(answer).toEqual({
              state: "queued",
              sentence: `Merging #${number} as it is on GitHub now.`,
              order: [number],
            });
          await rt.pullRequests.idle();
        } finally {
          w.host.ops.lazyMergeability = false;
          w.host.ops.lazyNullReads = 1;
        }
        expect(await w.github.getPullRequest(w.REPO, number)).toMatchObject({
          state: "closed",
          merged: false,
        });
        // Before the Overview lists again: never told as merged, and the two say the same; the
        // closed one no longer waits in either (the join's review: both named it until the next
        // listing, the chat with its closed address and "press Merge on the Overview").
        expect(await agree()).toBe(false);
        expect(told()).not.toContain(docsUrl);
        // The Overview lists again (it does after every press): the docs pull request no longer
        // waits; one the background closed is in the view's closed list, never as merged.
        const view = await client.projectPullRequests(project.id);
        expect(view.waiting.find((r) => r.number === number)).toBeUndefined();
        if (when === "in the press's background")
          expect(view.closed).toEqual([{ number, sentence: CLOSED }]);
        expect(await agree()).toBe(false);
        expect(await header()).toContain("1 pull request waits for you to merge");
        // The files lookup (files_list), written by the app, says the same.
        const toolSaid = () =>
          JSON.stringify(
            (chatCalls.at(-1)?.messages ?? []).filter(
              (m) => m.role === "user" && typeof m.content !== "string",
            ),
          );
        await say("tool: files_list {}");
        expect(toolSaid()).toContain("record:files");
        expect(toolSaid()).not.toContain(DOCS_MERGED);
        expect(toolSaid()).not.toContain(docsUrl);
        // The daemon starts again on the same home, with no listing first: the same.
        await rt.close();
        ({ rt, client, chatCalls } = await w.compose());
        expect(await agree()).toBe(false);
        expect(told()).not.toContain(docsUrl);
      } finally {
        await rt.close();
        await w.host.stop();
        rmSync(w.work, { recursive: true, force: true });
      }
    }, 240_000);
});
