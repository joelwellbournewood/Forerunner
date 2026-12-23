// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run, SystemClock } from "@forerunner/platform";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { actionsFor } from "../src/lib/task-actions.ts";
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
 * Here: Open this version and Take this work out, and the lines that write to the
 * person's work across a restart.
 */

describe("the UI client against the real daemon: Open this version and Take this work out (merged-actions, U-037)", () => {
  // The owner's decisions of 2026-11-02: "'Open this version' on a waiting PR: its files on the
  // PC to try before merging" and "'Take this work out' (revert PR naming later tasks that built
  // on it)". Before, a waiting pull request could be looked at only on GitHub, and nothing took
  // merged work out. Real git on the testenv fake GitHub behind the daemon's GitHub client.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let host: FakeGitHost;
  let github: GitHubHost;
  let token = "";
  let work = "";
  const FULL = "alice/shop";
  const REPO = { owner: "alice", name: "shop" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-merged-actions-"));
    const clock = new SystemClock();
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "shop",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# shop\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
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
    opts: { from?: string; dependsOn?: string[]; content?: string; second?: string } = {},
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
    // A second commit (another file): a squash of it differs from a rebase in git.
    if (opts.second) {
      writeFileSync(join(dir, opts.second), `export const g = "${opts.second}";\n`);
      await git.commitAll(`Add ${opts.second}`);
    }
    await git.push(branch);
    const pr = await github.createPullRequest(REPO, {
      title,
      body: "",
      head: branch,
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
    await rt.store.mergeRecord.pin({
      task_id: task.id,
      project_id: projectId,
      agent_id: rt.agent.id,
      pr_number: pr.number,
      pr_url: pr.htmlUrl,
      reviewed_head_sha: pr.head.sha,
      author_agent: rt.agent.id,
    });
    return { task, pr, branch, dir, git };
  }

  const hostGit = async (...args: string[]) =>
    (await run(["git", "--git-dir", host.repo(FULL)?.dir ?? "", ...args])).stdout.trim();

  it("Open this version on a waiting PR: its version in a folder on this computer, as merging would give it, under the copy's lock; the row says so; the folder goes once the PR is merged", async () => {
    const project = await youPressMerge(
      rt,
      await client.createProject({ name: "Shop", goal: "A shop", repos: [FULL] }),
    );
    const a = await doneTask(project.id, "Add the cart", "cart.ts");
    // main moves after the pull request left it: the preview holds both, as a merge would.
    await host.seedCommit(REPO, { "news.md": "# News\n" }, "Add the news", "main");
    const before = await client.projectPullRequests(project.id);
    expect(before.waiting.find((w) => w.number === a.pr.number)?.preview ?? null).toBeNull();
    // The copy's lock is held (a refresh or a docs write runs): the preview waits for it.
    let release: () => void = () => undefined;
    const held = rt.docs.withCopy(
      project.id,
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    let settled = false;
    const pressed = client.previewPullRequest(project.id, a.pr.number).finally(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(settled, "the preview went ahead while the copy's lock was held").toBe(false);
    release();
    await held;
    const answer = await pressed;
    expect(answer).toEqual({
      state: "ready",
      sentence: `#${a.pr.number} as it would be merged. Changes here are not kept.`,
      folder: expect.any(String),
      number: a.pr.number,
    });
    const folder = answer.folder ?? "";
    expect(folder.startsWith(join(rt.dirs.worktrees, "docs", "previews"))).toBe(true);
    expect(readFileSync(join(folder, "cart.ts"), "utf8")).toBe('export const f = "cart.ts";\n');
    expect(readFileSync(join(folder, "news.md"), "utf8")).toBe("# News\n");
    // Not the copy, and no Local only in it.
    expect(folder).not.toBe(rt.docs.copyDir(project.id));
    expect(existsSync(join(folder, "Local only"))).toBe(false);
    // The person's own git there, set up as Git for Windows sets it up (core.autocrlf=true; here
    // in a global config), reads the copy's config, which says our line endings (R-copystuck):
    // a file they change and put back is as merging would give it, not rewritten with CRLF.
    const windowsGit = join(work, "git-for-windows.gitconfig");
    writeFileSync(windowsGit, "[core]\n\tautocrlf = true\n");
    writeFileSync(join(folder, "cart.ts"), "// tried something\n");
    await run(["git", "-C", folder, "checkout", "--", "cart.ts"], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: windowsGit },
    });
    expect(readFileSync(join(folder, "cart.ts"), "utf8")).toBe('export const f = "cart.ts";\n');
    // The row carries it, read again (after a reload too).
    const after = await client.projectPullRequests(project.id);
    expect(after.waiting.find((w) => w.number === a.pr.number)?.preview).toEqual({
      folder,
      sentence: answer.sentence,
    });
    // Nothing was pushed: main and the PR's branch are as they were.
    expect(await hostGit("rev-parse", a.branch)).toBe(a.pr.head.sha);
    // A pull request that does not wait is refused with a sentence.
    expect(await client.previewPullRequest(project.id, 999)).toEqual({
      state: "refused",
      sentence: "#999 does not wait to be merged: it may be merged or closed already.",
      folder: null,
      number: 999,
    });
    // Merged in the app: the preview is removed.
    await client.mergePullRequest(project.id, a.pr.number);
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(a.task.id))?.state === "merged",
      "the pull request to be merged",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.task.id)),
      30_000,
    );
    await eventually(
      async () => !existsSync(folder),
      "the preview folder to be removed after the merge",
      async () => JSON.stringify(readdirSync(join(rt.dirs.worktrees, "docs", "previews"))),
      15_000,
    );
    // A pull request closed on GitHub: the Overview's next read removes its preview.
    const b = await doneTask(project.id, "Add the till", "till.ts");
    const second = await client.previewPullRequest(project.id, b.pr.number);
    expect(second.state).toBe("ready");
    expect(existsSync(join(second.folder ?? "", "till.ts"))).toBe(true);
    await github.updatePullRequest(REPO, b.pr.number, { state: "closed" });
    const closed = await client.projectPullRequests(project.id);
    expect(closed.waiting.some((w) => w.number === b.pr.number)).toBe(false);
    expect(existsSync(second.folder ?? "")).toBe(false);
  }, 120_000);
  it("Take this work out on a merged task of a chain: a pull request that reverts its merge, naming the task that built on it; main untouched; the row and the Overview say so; Merge in the app takes it out", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Till",
        goal: "A till",
        repos: [FULL],
      }),
    );
    const a = await doneTask(project.id, "Add the basket", "basket.ts");
    const b = await doneTask(project.id, "Add the receipt", "receipt.ts", {
      from: a.branch,
      dependsOn: [a.task.id],
    });
    await client.mergePullRequest(project.id, b.pr.number);
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(b.task.id))?.state === "merged",
      "both pull requests to be merged",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(b.task.id)),
      30_000,
    );
    const row = async (id: string) => (await client.tasks(project.id)).find((t) => t.id === id);
    // Before: a merged task offered Redo only, and nothing could take its work out of main.
    expect((await row(a.task.id))?.display).toMatchObject({
      label: "Merged",
      takeOut: { state: "offered" },
    });
    const mainBefore = await hostGit("rev-parse", "main");
    const answer = await client.takeOutTask(a.task.id);
    expect(answer).toEqual({
      state: "opened",
      sentence: `Opened #${answer.number} to take "Add the basket" out: merge it to remove the work and check "Add the receipt", which built on it, or close it to keep the work.`,
      number: expect.any(Number),
      url: expect.stringContaining(`/pull/${answer.number}`),
      builtOn: ["Add the receipt"],
    });
    const n = answer.number ?? 0;
    // On the host: its own branch and pull request into main, naming the task built on it;
    // main itself is untouched.
    expect(await hostGit("rev-parse", "main")).toBe(mainBefore);
    const pr = await github.getPullRequest(REPO, n);
    expect(pr).toMatchObject({ title: "Take out: Add the basket", state: "open" });
    expect(pr.base.ref).toBe("main");
    expect(pr.body).toContain('Later tasks built on it: "Add the receipt".');
    expect(pr.body).toContain(`(#${a.pr.number}, merged)`);
    // The task's row says it (the merge record keeps it; the describe below starts the daemon
    // again on the same home and reads it there).
    expect((await row(a.task.id))?.display).toMatchObject({
      label: `Taken out in #${n} (waiting for you to merge)`,
      takeOut: { state: "open", number: n },
    });
    expect((await rt.store.mergeRecord.forTask(a.task.id))?.take_out_state).toBe("open");
    // A second press is refused with what is going on.
    expect((await client.takeOutTask(a.task.id)).sentence).toBe(
      `"Add the basket" is being taken out in #${n}: merge #${n} to finish it.`,
    );
    // The Overview lists it under Waiting for you to merge, with Merge.
    const listed = (await client.projectPullRequests(project.id)).waiting.find(
      (w) => w.number === n,
    );
    expect(listed).toMatchObject({
      kind: "take_out",
      taskId: a.task.id,
      title: "Take out: Add the basket",
      merge: { state: "ready", canMerge: true },
    });
    // Merge in the app: as it is (it has no record of its own); the work leaves main.
    expect((await client.mergePullRequest(project.id, n)).state).toBe("queued");
    await eventually(
      async () => (await rt.store.mergeRecord.forTask(a.task.id))?.take_out_state === "merged",
      "the take-out to be merged",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.task.id)),
      30_000,
    );
    expect((await row(a.task.id))?.display?.label).toBe(`Taken out in #${n}`);
    expect(await hostGit("ls-tree", "--name-only", "main")).not.toContain("basket.ts");
    expect(await hostGit("ls-tree", "--name-only", "main")).toContain("receipt.ts");
  }, 120_000);

  it("a pull request squash-merged on GitHub: Take this work out reverts the squash (main's tree after its merge equals main's before the squash); an unknown shape and a conflict are said in words", async () => {
    const project = await youPressMerge(
      rt,
      await pairBeforeTheRule(rt, client, {
        name: "Kiosk",
        goal: "A kiosk",
        repos: [FULL],
      }),
    );
    // Two commits: a squash of one commit looks like a rebase in git, and is then said to be
    // "merged" (capabilities take-out.test.ts).
    const c = await doneTask(project.id, "Add the menu", "menu.ts", { second: "prices.ts" });
    const treeBefore = await hostGit("rev-parse", "main^{tree}");
    // Merged on GitHub's website by squash, as the watcher then records it.
    const squashed = await github.mergePullRequest(REPO, c.pr.number, {
      method: "squash",
      sha: c.pr.head.sha,
    });
    const record = await rt.store.mergeRecord.forTask(c.task.id);
    if (!record) throw new Error("no record");
    await rt.store.mergeRecord.move(record.id, "merged", {
      merge_sha: squashed.sha,
      method: "squash",
    });
    const answer = await client.takeOutTask(c.task.id);
    expect(answer.state).toBe("opened");
    const n = answer.number ?? 0;
    expect((await github.getPullRequest(REPO, n)).body).toContain(
      `(#${c.pr.number}, squash-merged)`,
    );
    const merged = await github.mergePullRequest(REPO, n, {});
    expect(merged.merged).toBe(true);
    expect(await hostGit("rev-parse", "main^{tree}")).toBe(treeBefore);

    // A record whose merge commit is not the pull request's work in any shape: refused.
    const d = await doneTask(project.id, "Add the hours", "hours.ts");
    await github.mergePullRequest(REPO, d.pr.number, { method: "squash", sha: d.pr.head.sha });
    const other = await host.seedCommit(REPO, { "other.md": "other\n" }, "other work", "main");
    const recordD = await rt.store.mergeRecord.forTask(d.task.id);
    if (!recordD) throw new Error("no record");
    await rt.store.mergeRecord.move(recordD.id, "merged", { merge_sha: other.sha });
    expect(await client.takeOutTask(d.task.id)).toEqual({
      state: "refused",
      sentence: `#${d.pr.number} was merged in a way Forerunner cannot undo safely; undo it on GitHub.`,
      number: null,
      url: null,
      builtOn: [],
    });

    // Later work changed the same lines: nothing is pushed, and one question in the Inbox asks
    // for a task that takes it out by hand (F111, ADR 0130). The title holds a colon, as
    // planners' titles often do.
    const e = await doneTask(project.id, "Set the price: one dollar", "price.ts", {
      content: "export const price = 1;\n",
    });
    const mergedE = await github.mergePullRequest(REPO, e.pr.number, { sha: e.pr.head.sha });
    const recordE = await rt.store.mergeRecord.forTask(e.task.id);
    if (!recordE) throw new Error("no record");
    await rt.store.mergeRecord.move(recordE.id, "merged", {
      merge_sha: mergedE.sha,
      method: "merge",
    });
    await host.seedCommit(REPO, { "price.ts": "export const price = 2;\n" }, "new price", "main");
    const branches = (await github.listBranches(REPO)).map((x) => x.name).sort();
    const conflict = await client.takeOutTask(e.task.id);
    const sentence =
      '"Set the price: one dollar" cannot simply be undone: later work changed the same lines in price.ts after it. Your Inbox asks if an agent should take it out by hand.';
    expect(conflict).toEqual({ state: "conflict", sentence, number: null, url: null, builtOn: [] });
    expect((await github.listBranches(REPO)).map((x) => x.name).sort()).toEqual(branches);
    // A second press asks nothing twice.
    expect((await client.takeOutTask(e.task.id)).sentence).toBe(sentence);
    const asked = (await client.inbox(rt.human.id)).requests.filter(
      (r) => r.status === "open" && r.title?.includes("Take out"),
    );
    expect(asked.map((r) => [r.projectName, r.title])).toEqual([
      ["Kiosk", 'Add "Take out: Set the price: one dollar" to Kiosk?'],
    ]);
    const card = asked[0];
    if (!card) throw new Error("no question");
    expect(JSON.stringify([card.body, card.details, card.lists])).toContain("What #");
    // Its Yes said "Makes the change now." while it adds a task that costs money (the walk of
    // 2026-12-23, point 7).
    expect(card.choices?.[0]).toMatchObject({
      label: "Yes",
      explain: expect.stringMatching(
        /^Adds the task, about \$\d+\.\d\d\. An agent does it once a session runs\.$/,
      ),
    });
    await client.answerRequest(card.id, { version: card.version, answer: "yes" });
    await rt.syncApprovals();
    const made = (await client.tasks(project.id)).find((t) => t.title.startsWith("Take out: "));
    expect(made).toMatchObject({
      title: "Take out: Set the price: one dollar",
      status: "ready",
      acceptanceCriteria: [
        `What #${e.pr.number} added or changed in price.ts is gone.`,
        "Kept as it is, and it works: later changes.",
      ],
    });
    // Pressed again while that task is there: said, not asked.
    expect((await client.takeOutTask(e.task.id)).sentence).toBe(
      'The task "Take out: Set the price: one dollar" takes the work of "Set the price: one dollar" out by hand.',
    );
  }, 120_000);

  // The walk of 2026-12-23, points 3, 4, 7 and 15.
  describe("taken out whole, and put back", () => {
    const onMain = async (file: string) => `${await hostGit("show", `main:${file}`)}\n`;
    const isOnMain = async (file: string) =>
      (await hostGit("ls-tree", "--name-only", "main")).split("\n").includes(file);

    /** A done task merged as the app merges it. */
    async function mergedTask(
      projectId: string,
      title: string,
      file: string,
      content: string,
      second?: string,
    ) {
      const done = await doneTask(projectId, title, file, {
        content,
        ...(second ? { second } : {}),
      });
      await mergedNow(done.task.id, done.pr.number);
      return done;
    }
    async function mergedNow(taskId: string, number: number) {
      const merged = await github.mergePullRequest(REPO, number, {});
      const record = await rt.store.mergeRecord.forTask(taskId);
      if (!record) throw new Error("no record");
      await rt.store.mergeRecord.move(record.id, "merged", {
        merge_sha: merged.sha,
        method: "merge",
      });
    }
    const newProject = async (name: string) =>
      youPressMerge(rt, await pairBeforeTheRule(rt, client, { name, goal: "g", repos: [FULL] }));
    const rowOf = async (projectId: string, id: string) =>
      (await client.tasks(projectId)).find((t) => t.id === id);
    const pressMerge = async (projectId: string, number: number, until: () => Promise<boolean>) => {
      expect((await client.mergePullRequest(projectId, number)).state).toBe("queued");
      await eventually(until, `#${number} to be merged`, async () => "not yet", 30_000);
    };

    it("a line in a list every task adds to comes out alone; the question before says so, and Put it back brings it in again", async () => {
      const project = await newProject("Changes");
      await host.seedCommit(REPO, { "changes.md": "# Changes\n" }, "a list", "main");
      const a = await mergedTask(
        project.id,
        "Add the news",
        "changes.md",
        `${await onMain("changes.md")}- news\n`,
        "news.ts",
      );
      await mergedTask(
        project.id,
        "Add the map",
        "changes.md",
        `${await onMain("changes.md")}- map\n`,
      );
      const before = await hostGit("rev-parse", "main");
      expect(await client.takeOutLook(a.task.id)).toEqual({
        result: "whole",
        sentence:
          "Its changes come out of 2 files by a pull request that you merge. What was done since stays, and you can put it back.",
        builtOn: ["Add the map"],
        byHand: null,
      });
      // Looking changes nothing.
      expect(await hostGit("rev-parse", "main")).toBe(before);
      expect((await rowOf(project.id, a.task.id))?.display?.takeOut?.state).toBe("offered");

      const out = await client.takeOutTask(a.task.id);
      expect(out.state).toBe("opened");
      const outState = async () => (await rt.store.mergeRecord.forTask(a.task.id))?.take_out_state;
      await pressMerge(project.id, out.number ?? 0, async () => (await outState()) === "merged");
      expect(await onMain("changes.md")).toBe("# Changes\n- map\n");
      expect(await isOnMain("news.ts")).toBe(false);

      const back = await client.putBackTask(a.task.id);
      expect(back).toMatchObject({
        state: "opened",
        sentence: `Opened #${back.number} to put "Add the news" back: merge it to have the work again, or close it to leave the work out.`,
      });
      expect(await github.getPullRequest(REPO, back.number ?? 0)).toMatchObject({
        title: "Put back: Add the news",
        state: "open",
      });
      expect((await rowOf(project.id, a.task.id))?.display).toMatchObject({
        label: `Being put back in #${back.number} (waiting for you to merge)`,
        takeOut: { state: "putting_back", number: back.number },
      });
      expect((await client.putBackTask(a.task.id)).sentence).toBe(
        `"Add the news" is being put back in #${back.number}: merge #${back.number} to finish it.`,
      );
      const waiting = (await client.projectPullRequests(project.id)).waiting;
      expect(waiting.filter((w) => w.kind !== "docs")).toEqual([
        expect.objectContaining({ kind: "put_back", title: "Put back: Add the news" }),
      ]);
      await pressMerge(project.id, back.number ?? 0, async () => (await outState()) === null);
      expect(await onMain("changes.md")).toBe("# Changes\n- news\n- map\n");
      expect(await isOnMain("news.ts")).toBe(true);
      // As before it was taken out: it can be taken out again.
      expect((await rowOf(project.id, a.task.id))?.display).toMatchObject({
        label: "Merged",
        takeOut: { state: "offered" },
      });
      const again = await client.takeOutTask(a.task.id);
      expect(again.state).toBe("opened");
      await pressMerge(project.id, again.number ?? 0, async () => (await outState()) === "merged");
      expect(await onMain("changes.md")).toBe("# Changes\n- map\n");
      expect(await isOnMain("news.ts")).toBe(false);
    }, 180_000);

    it("a task done again goes with its first version, not only with what the second one changed", async () => {
      const project = await newProject("Again");
      const a = await mergedTask(
        project.id,
        "Add the shelf",
        "shelf.txt",
        "one\ntwo\n",
        "shelf.ts",
      );
      // Done again: a new pull request that changes one line of the first one's file.
      const row = await rt.store.task.mustGet(a.task.id);
      await a.git.fetch();
      const branch = `${a.branch}-again`;
      await a.git.createBranch(branch, "origin/main");
      writeFileSync(join(a.dir, "shelf.txt"), "one\nzwei\n");
      await a.git.commitAll("Second try");
      await a.git.push(branch);
      const pr = await github.createPullRequest(REPO, {
        title: row.title,
        body: "",
        head: branch,
        base: "main",
      });
      await rt.store.task.patch(a.task.id, { pr_url: pr.htmlUrl, branch });
      await rt.store.mergeRecord.pin({
        task_id: a.task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      await mergedNow(a.task.id, pr.number);
      expect(await isOnMain("shelf.ts")).toBe(true);

      const out = await client.takeOutTask(a.task.id);
      expect(out.state).toBe("opened");
      expect((await github.getPullRequest(REPO, out.number ?? 0)).body).toContain(
        `(#${pr.number}, merged), with its first version (#${a.pr.number})`,
      );
      await github.mergePullRequest(REPO, out.number ?? 0, {});
      expect([await isOnMain("shelf.txt"), await isOnMain("shelf.ts")]).toEqual([false, false]);
      // Both versions come back in one go.
      await client.projectPullRequests(project.id);
      const back = await client.putBackTask(a.task.id);
      expect(back.state).toBe("opened");
      await github.mergePullRequest(REPO, back.number ?? 0, {});
      expect(await onMain("shelf.txt")).toBe("one\nzwei\n");
      expect(await isOnMain("shelf.ts")).toBe(true);
    }, 120_000);

    it("work that needs an agent to come out: said before the yes with about what it costs, the task is made at once, and once that is merged the row says so and offers Put it back", async () => {
      const project = await newProject("By hand");
      const a = await mergedTask(project.id, "Set the size", "size.ts", "export const size = 1;\n");
      const b = await mergedTask(project.id, "Make it big", "size.ts", "export const size = 9;\n");
      const look = await client.takeOutLook(a.task.id);
      expect(look).toEqual({
        result: "by_hand",
        sentence:
          'It does not come out by itself: "Make it big" changed the same lines in size.ts after it.',
        builtOn: ["Make it big"],
        byHand: { title: "Take out: Set the size", sentence: expect.any(String) },
      });
      expect(look.byHand?.sentence).toMatch(
        /^An agent can take it out by hand, as a task of its own for about \$\d+\.\d\d\. It keeps what came later\.$/,
      );
      const inbox = (await client.inbox(rt.human.id)).requests.length;
      const added = await client.takeOutTask(a.task.id, { byHand: true });
      expect(added.state).toBe("task_added");
      expect(added.sentence).toMatch(/^Added "Take out: Set the size" to By hand\./);
      // At once: no question in the Inbox for what was just answered.
      expect((await client.inbox(rt.human.id)).requests.length).toBe(inbox);
      const hand = (await client.tasks(project.id)).find((t) => t.title.startsWith("Take out: "));
      if (!hand) throw new Error("no task");
      expect(hand.status).toBe("ready");
      const row = await rowOf(project.id, a.task.id);
      expect(row?.display).toMatchObject({
        label: "Merged (a task takes it out)",
        detail: 'The task "Take out: Set the size" takes its work out by hand.',
        takeOut: { state: "by_hand" },
      });
      expect(actionsFor(row?.display?.key as never, row)).toEqual([]);
      expect((await client.takeOutTask(a.task.id)).sentence).toBe(
        'The task "Take out: Set the size" takes the work of "Set the size" out by hand.',
      );
      const redo = client.taskAction(a.task.id, { version: row?.version ?? 0, action: "redo" });
      await expect(redo).rejects.toThrow(/is being taken out by the task "Take out: Set the size"/);

      // The agent did it, and its pull request is merged in the app.
      const dir = join(work, "by-hand");
      const git = new GitOps({ cwd: dir, identity, auth: { token } });
      await git.clone(host.cloneUrl(FULL));
      await git.createBranch("fr/by-hand", "origin/main");
      writeFileSync(join(dir, "size.ts"), "export const big = 9;\n");
      await git.commitAll("Take out");
      await git.push("fr/by-hand");
      const pr = await github.createPullRequest(REPO, {
        title: hand.title,
        body: "",
        head: "fr/by-hand",
        base: "main",
      });
      await rt.store.task.patch(hand.id, {
        status: "done",
        pr_url: pr.htmlUrl,
        branch: "fr/by-hand",
      });
      await rt.store.mergeRecord.pin({
        task_id: hand.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      await pressMerge(
        project.id,
        pr.number,
        async () =>
          (await rowOf(project.id, a.task.id))?.display?.label === `Taken out in #${pr.number}`,
      );
      const out = await rowOf(project.id, a.task.id);
      expect(actionsFor(out?.display?.key as never, out)).toEqual(["redo", "put_back"]);
      const back = await client.putBackTask(a.task.id);
      expect(back.state).toBe("opened");
      await github.mergePullRequest(REPO, back.number ?? 0, {});
      expect(await onMain("size.ts")).toBe("export const size = 9;\n");
      await client.projectPullRequests(project.id);
      expect((await rowOf(project.id, a.task.id))?.display?.label).toBe("Merged");
      expect((await rowOf(project.id, b.task.id))?.display?.label).toBe("Merged");
    }, 180_000);
  });
});

describe("the UI client against the real daemon: a take-out and a preview survive a restart (merged-actions, validation rule 4)", () => {
  // The review of merged-actions: the take-out's columns on the merge record (migration 0007),
  // the preview's record (preview.json) and its git worktree beside the copy were never read
  // back by a daemon started again on the same home. Real git on the testenv fake GitHub; the
  // state in a file, as on the person's computer.
  const FULL = "alice/stall";
  const REPO = { owner: "alice", name: "stall" };
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  it("after the daemon starts again: the row still reads 'Taken out in #N (waiting for you to merge)', the Overview lists the take-out with Merge and the waiting pull request with its folder; Merge and a merge on GitHub then finish the take-outs, and the preview goes once its pull request is merged", async () => {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-take-out-restart-"));
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name: "stall",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# stall\n" },
    });
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const compose = async () => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(
        {},
        {
          env,
          dirs,
          stateUrl,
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
            stateUrl,
          },
        },
      );
    };
    const hostGit = async (...args: string[]) =>
      (await run(["git", "--git-dir", host.repo(FULL)?.dir ?? "", ...args])).stdout.trim();

    /** A done task with its pull request on the host, as a session leaves it. */
    async function doneTask(rt: RuntimeApp, projectId: string, title: string, file: string) {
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
      const git = new GitOps({ cwd: dir, identity, auth: { token } });
      await git.clone(host.cloneUrl(FULL));
      const branch = `fr/${file.replace(/\W+/g, "-")}-${task.id.slice(-6).toLowerCase()}`;
      await git.createBranch(branch, "origin/main");
      writeFileSync(join(dir, file), `export const f = "${file}";\n`);
      await git.commitAll(`Add ${file}`);
      await git.push(branch);
      const pr = await github.createPullRequest(REPO, {
        title,
        body: "",
        head: branch,
        base: "main",
      });
      await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: projectId,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      return { task, pr };
    }
    /** Merge in the app, then wait for the record to say merged. */
    async function mergeInApp(
      rt: RuntimeApp,
      client: DaemonClient,
      projectId: string,
      t: Awaited<ReturnType<typeof doneTask>>,
    ) {
      expect((await client.mergePullRequest(projectId, t.pr.number)).state).toBe("queued");
      await eventually(
        async () => (await rt.store.mergeRecord.forTask(t.task.id))?.state === "merged",
        `#${t.pr.number} to be merged`,
        async () => JSON.stringify(await rt.store.mergeRecord.forTask(t.task.id)),
        30_000,
      );
    }

    let first: Awaited<ReturnType<typeof compose>> | null = await compose();
    let second: Awaited<ReturnType<typeof compose>> | null = null;
    try {
      // Before the restart: two merged tasks taken out (both wait), and one pull request waiting
      // with its version on this computer.
      const project = await youPressMerge(
        first.rt,
        await first.client.createProject({
          name: "Stall",
          goal: "A market stall's page",
          repos: [FULL],
        }),
      );
      const a = await doneTask(first.rt, project.id, "Add the stall", "stall.ts");
      const b = await doneTask(first.rt, project.id, "Add the till", "till.ts");
      await mergeInApp(first.rt, first.client, project.id, a);
      await mergeInApp(first.rt, first.client, project.id, b);
      const outA = await first.client.takeOutTask(a.task.id);
      const outB = await first.client.takeOutTask(b.task.id);
      expect([outA.state, outB.state]).toEqual(["opened", "opened"]);
      const n = outA.number ?? 0;
      const m = outB.number ?? 0;
      const c = await doneTask(first.rt, project.id, "Add the sign", "sign.ts");
      const preview = await first.client.previewPullRequest(project.id, c.pr.number);
      expect(preview.state).toBe("ready");
      const folder = preview.folder ?? "";
      expect(readFileSync(join(folder, "sign.ts"), "utf8")).toBe('export const f = "sign.ts";\n');
      const mainBefore = await hostGit("rev-parse", "main");
      await first.rt.close();
      first = null;

      // The daemon starts again on the same home.
      second = await compose();
      const { client, rt } = second;
      const row = async (id: string) => (await client.tasks(project.id)).find((t) => t.id === id);
      expect((await row(a.task.id))?.display).toMatchObject({
        label: `Taken out in #${n} (waiting for you to merge)`,
        takeOut: { state: "open", number: n },
      });
      expect((await row(b.task.id))?.display).toMatchObject({
        label: `Taken out in #${m} (waiting for you to merge)`,
        takeOut: { state: "open", number: m },
      });
      const prs = await client.projectPullRequests(project.id);
      expect(prs.waiting.find((w) => w.number === n)).toMatchObject({
        kind: "take_out",
        taskId: a.task.id,
        title: "Take out: Add the stall",
        merge: { state: "ready", canMerge: true },
      });
      expect(prs.waiting.find((w) => w.number === c.pr.number)?.preview).toEqual({
        folder,
        sentence: preview.sentence,
      });
      expect(readFileSync(join(folder, "sign.ts"), "utf8")).toBe('export const f = "sign.ts";\n');
      // A second press after the restart still says what is going on; main is untouched.
      expect((await client.takeOutTask(a.task.id)).sentence).toBe(
        `"Add the stall" is being taken out in #${n}: merge #${n} to finish it.`,
      );
      expect(await hostGit("rev-parse", "main")).toBe(mainBefore);

      // #m merged on GitHub: the next read of the Overview (or the watcher's poll) settles it.
      expect((await github.mergePullRequest(REPO, m, {})).merged).toBe(true);
      await eventually(
        async () => {
          await client.projectPullRequests(project.id);
          return (await row(b.task.id))?.display?.label === `Taken out in #${m}`;
        },
        `the row to read "Taken out in #${m}" after #${m} was merged on GitHub`,
        async () => JSON.stringify((await row(b.task.id))?.display),
        30_000,
      );
      // #n merged in the app: the row says it, and the work left main.
      expect((await client.mergePullRequest(project.id, n)).state).toBe("queued");
      await eventually(
        async () => (await rt.store.mergeRecord.forTask(a.task.id))?.take_out_state === "merged",
        `#${n} to be merged`,
        async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.task.id)),
        30_000,
      );
      expect((await row(a.task.id))?.display?.label).toBe(`Taken out in #${n}`);
      const files = await hostGit("ls-tree", "--name-only", "main");
      expect(files).not.toContain("stall.ts");
      expect(files).not.toContain("till.ts");
      // The previewed pull request merged in the app: its folder goes, and no row offers one.
      await mergeInApp(rt, client, project.id, c);
      await eventually(
        async () => !existsSync(folder),
        "the preview folder to be removed after its pull request was merged",
        async () => JSON.stringify(readdirSync(join(dirs.worktrees, "docs", "previews"))),
        15_000,
      );
      expect((await client.projectPullRequests(project.id)).waiting.some((w) => w.preview)).toBe(
        false,
      );
    } finally {
      await first?.rt.close();
      await second?.rt.close();
      await host.stop();
    }
  }, 180_000);
});

describe("w8i-redo-tests, wave 8: lines that write to the person's work, through the UI's client, each across a restart (W8i-tc-takeouttests)", () => {
  // W8e-left-70's rest (L4i-left-13, L4e-left-9): the take-out of a merged-through task pressed in
  // the Inbox, L4-github-122's rebuild card Merge after a merge on GitHub, the Redo-after-join
  // count (L4-github-116) and the watcher on a cancelled task's pull request merged on GitHub were
  // covered at the composed level only. Here each runs through the UI's client against the real
  // daemon, on real git and the fake GitHub, and is read again after the daemon starts again on
  // the same home (validation rules 3 and 4).
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** A repository project on the fake GitHub, the watcher polled by the test, recomposable. */
  async function repoWorld(name: string) {
    const work = mkdtempSync(join(tmpdir(), `fr-ui-real-w8i-out-${name}-`));
    homes.push(work);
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
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const compose = async () => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(
        {},
        {
          env: homeEnv,
          dirs: appDirs({ env: homeEnv }),
          stateUrl,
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
            stateUrl,
          },
        },
      );
    };
    const hostGit = async (...args: string[]) =>
      (
        await run(["git", "--git-dir", host.repo(`alice/${name}`)?.dir ?? "", ...args])
      ).stdout.trim();
    return { host, github, REPO, compose, hostGit };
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
  /** The project's open pull requests on the host, by title. */
  async function openTitles(w: Awaited<ReturnType<typeof repoWorld>>): Promise<string[]> {
    return (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
  }

  it("Take this work out pressed in the Inbox for a task whose change reached main through another pull request: one take-out pull request that removes only that task's change; after a restart the card, the row and the Overview say the same, the start's sync opens no second one, and Merge on the Overview takes only that change out of main", async () => {
    const w = await repoWorld("w8iout");
    let { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/w8iout"],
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
      await settleSessions(rt);
      const [prA, prB] = [
        prOf((await rt.store.task.mustGet(a.id)).pr_url),
        prOf((await rt.store.task.mustGet(b.id)).pr_url),
      ];
      // A is closed on GitHub and B, which holds A's change, is merged there; one poll.
      await w.github.updatePullRequest(w.REPO, prA, { state: "closed" });
      expect((await w.github.mergePullRequest(w.REPO, prB)).merged).toBe(true);
      await w.host.settle();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      const mainFiles = async () =>
        (await w.hostGit("ls-tree", "-r", "--name-only", "main")).split("\n");
      expect(await mainFiles()).toEqual(
        expect.arrayContaining(["kite/club.txt", "kite/club-day.txt"]),
      );
      const cardsOfA = async (c: DaemonClient) =>
        (await c.inbox(me.id)).requests.filter((r) => r.taskId === a.id);
      const [card] = (await cardsOfA(client)).filter((r) => r.status === "open");
      expect(card?.choices?.map((x) => x.label)).toEqual(["Take this work out", "Keep it"]);
      // The person presses Take this work out: the option string the Inbox shows.
      const takeOut = card?.choices?.find((x) => x.label === "Take this work out")?.label ?? "";
      const answered = await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: takeOut,
      });
      const outs = (await w.github.listPullRequests(w.REPO, { state: "open" })).filter((p) =>
        p.title.startsWith("Take out:"),
      );
      expect(outs.map((p) => p.title)).toEqual(["Take out: Write kite/club.txt with one line"]);
      const n = outs[0]?.number ?? 0;
      const opened = `Opened #${n} to take "Write kite/club.txt with one line" out: merge it to remove the work and check "Write kite/club-day.txt after the club file", which built on it, or close it to keep the work.`;
      // The card the answer route gives back says what came of it (design §3.8).
      expect(answered.outcome).toBe(opened);
      // The take-out removes A's change only: B's file stays.
      const outBranch = outs[0]?.head.ref ?? "";
      expect(await w.hostGit("diff", "--name-status", "main", outBranch)).toBe("D\tkite/club.txt");
      // Nothing reached main before the person's Merge.
      expect(await mainFiles()).toContain("kite/club.txt");
      const check = async (c: DaemonClient) => {
        const view = (await cardsOfA(c)).find((r) => r.id === card?.id);
        expect(view?.status).toBe("answered");
        expect(view?.outcome).toBe(opened);
        expect((await c.tasks(project.id)).find((t) => t.id === a.id)?.display).toMatchObject({
          label: `Taken out in #${n} (waiting for you to merge)`,
          takeOut: { state: "open", number: n },
        });
        expect(
          (await c.projectPullRequests(project.id)).waiting.find((r) => r.number === n),
        ).toMatchObject({
          kind: "take_out",
          taskId: a.id,
          title: "Take out: Write kite/club.txt with one line",
          merge: { state: "ready", canMerge: true },
        });
        expect((await openTitles(w)).filter((t) => t.startsWith("Take out:"))).toEqual([
          "Take out: Write kite/club.txt with one line",
        ]);
      };
      await check(client);
      // The daemon starts again on the same home; its first sync and poll open nothing more.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await w.compose());
      await rt.syncApprovals();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      await check(client);
      // A second press on the row says what goes on; main is untouched.
      expect((await client.takeOutTask(a.id)).sentence).toBe(
        `"Write kite/club.txt with one line" is being taken out in #${n}: merge #${n} to finish it.`,
      );
      // Merge on the Overview: only A's change leaves main.
      expect((await client.mergePullRequest(project.id, n)).state).toBe("queued");
      await eventually(
        async () => (await rt.store.mergeRecord.forTask(a.id))?.take_out_state === "merged",
        `#${n} to be merged (at least 30 s)`,
        async () => JSON.stringify(await rt.store.mergeRecord.forTask(a.id)),
        30_000,
      );
      expect((await client.tasks(project.id)).find((t) => t.id === a.id)?.display?.label).toBe(
        `Taken out in #${n}`,
      );
      const after = await mainFiles();
      expect(after).not.toContain("kite/club.txt");
      expect(after).toContain("kite/club-day.txt");
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);
  it("L4-github-122: the rebuild card filed before a restart, its pull request merged on GitHub after it, and Merge pressed in the Inbox with no poll between: the card says '#B was merged on GitHub already.', the record says merged on GitHub, the row reads Merged, and all of it reads the same after the daemon starts again", async () => {
    const w = await repoWorld("w8i122");
    let { rt, client } = await w.compose();
    try {
      const me = await client.me();
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/w8i122"],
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
      await settleSessions(rt);
      const [prA, prB] = [
        prOf((await rt.store.task.mustGet(a.id)).pr_url),
        prOf((await rt.store.task.mustGet(b.id)).pr_url),
      ];
      // A is closed on GitHub: the poll rebuilds B without it and files the rebuild card.
      await w.github.updatePullRequest(w.REPO, prA, { state: "closed" });
      await w.host.settle();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      const cardsOfB = async (c: DaemonClient) =>
        (await c.inbox(me.id)).requests.filter((r) => r.taskId === b.id);
      const [filed] = (await cardsOfB(client)).filter((r) => r.status === "open");
      expect(filed?.choices?.map((x) => x.label)).toEqual(["Merge", "Redo"]);
      // The daemon starts again; then B is merged on GitHub and no poll reads it.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await w.compose());
      expect((await w.github.mergePullRequest(w.REPO, prB)).merged).toBe(true);
      await w.host.settle();
      const [card] = (await cardsOfB(client)).filter((r) => r.status === "open");
      expect(card?.id).toBe(filed?.id);
      const merge = card?.choices?.find((x) => x.label === "Merge")?.label ?? "";
      const answered = await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: merge,
      });
      const already = `#${prB} was merged on GitHub already.`;
      // Before L4-github-122: "Merged #2." (as if Forerunner had merged it).
      expect(answered.outcome).toBe(already);
      const check = async (c: DaemonClient, r: RuntimeApp) => {
        expect((await cardsOfB(c)).find((x) => x.id === card?.id)?.outcome).toBe(already);
        expect(await r.store.mergeRecord.forTask(b.id)).toMatchObject({
          state: "merged",
          last_outcome: "merged_on_host",
        });
        expect((await c.tasks(project.id)).find((t) => t.id === b.id)?.display?.label).toBe(
          "Merged",
        );
        // Nothing more was merged or opened by Forerunner (the project's docs pull request,
        // opened at its first start, is the only one open).
        expect(await openTitles(w)).toEqual(["docs: add the standard project docs"]);
      };
      await check(client, rt);
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await w.compose());
      await rt.syncApprovals();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      await check(client, rt);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("L4-github-116: a task moved by Make one project reads its own run and accept on the kept project's Costs (runs 1, accepted 1); redone there and run again it reads 2 and 2, its dollar figure is its two runs' and the closed project's ledger keeps its own; the same after the daemon starts again", async () => {
    const w = await repoWorld("w8ijoin");
    let { rt, client } = await w.compose();
    try {
      const kite = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "Kites",
          repos: ["alice/w8ijoin"],
        }),
      );
      const moved = await client.createTask(kite.id, {
        title: "Write kite/rules.txt with the rules",
        outcome: "kite/rules.txt lists the rules",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, kite.id);
      await settleSessions(rt);
      const before = (await client.costs({ projectId: kite.id })).byTask.find(
        (x) => x.key === moved.id,
      );
      expect(before).toMatchObject({ runs: 1, accepted: 1, tries: 1 });
      const kiteTotals = (await client.costs({ projectId: kite.id })).totals;
      const site = await youPressMerge(
        rt,
        await pairBeforeTheRule(rt, client, {
          name: "Site",
          goal: "A site",
          repos: ["alice/w8ijoin"],
        }),
      );
      const joined = await client.executeCommands({
        commands: [{ name: "project.join", params: { keep: site.id, close: [kite.id] } }],
        wordsUsed: "Make one project (Overview)",
        source: "ui",
        projectId: site.id,
        confirm: "tap",
      });
      expect(joined.status).toBe("done");
      const movedRow = async (c: DaemonClient) =>
        (await c.costs({ projectId: site.id })).byTask.find((x) => x.key === moved.id);
      // The moved task's own run and accept, at the amount it cost on Kite club.
      expect(await movedRow(client)).toMatchObject({
        runs: 1,
        accepted: 1,
        tries: 1,
        cost: before?.cost,
      });
      // Redo on the kept project's Tasks tab, then a session there.
      const row = (await client.tasks(site.id)).find((t) => t.id === moved.id);
      expect(row?.status).toBe("done");
      await client.taskAction(moved.id, { version: row?.version ?? 0, action: "redo" });
      await runSession(client, site.id);
      await settleSessions(rt);
      expect((await client.tasks(site.id)).find((t) => t.id === moved.id)?.status).toBe("done");
      const check = async (c: DaemonClient) => {
        const twice = await movedRow(c);
        // Before L4-github-116: "6 · 0 / 6 (0%)" (the ledger rows counted as runs).
        expect(twice).toMatchObject({ runs: 2, accepted: 2, tries: 2 });
        // Its dollar figure is its two runs': the first one's, unchanged by the join, and more.
        expect(twice?.cost.usdMicro ?? 0).toBeGreaterThan(before?.cost.usdMicro ?? 0);
        // The closed project's own ledger is as it was before the join.
        expect((await c.costs({ projectId: kite.id })).totals).toEqual(kiteTotals);
      };
      await check(client);
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await w.compose());
      await check(client);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);

  it("a cancelled task's pull request merged on GitHub: the watcher's poll records it merged on GitHub once, the Last result says 'Since then: merged #N.', chat is told it was merged, and after the daemon starts again its first poll reads it as it was and says nothing new", async () => {
    const w = await repoWorld("w8icanc");
    let { rt, client, chatCalls } = await w.compose();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Trips",
          goal: "The trips pages",
          repos: ["alice/w8icanc"],
        }),
      );
      const t = await client.createTask(project.id, {
        title: "Write trips/old.txt with the old trips",
        outcome: "trips/old.txt lists the old trips",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, project.id);
      await settleSessions(rt);
      const pr = prOf((await rt.store.task.mustGet(t.id)).pr_url);
      // Redo, then Cancel, on the Tasks tab: the pull request stays open on GitHub.
      let row = (await client.tasks(project.id)).find((x) => x.id === t.id);
      await client.taskAction(t.id, { version: row?.version ?? 0, action: "redo" });
      row = (await client.tasks(project.id)).find((x) => x.id === t.id);
      await client.taskAction(t.id, { version: row?.version ?? 0, action: "cancel" });
      expect((await client.tasks(project.id)).find((x) => x.id === t.id)?.status).toBe("cancelled");
      expect(
        (await client.projectPullRequests(project.id)).waiting.find((r) => r.number === pr),
      ).toMatchObject({ kind: "cancelled", taskId: t.id });
      // Someone merges it on GitHub; one poll.
      expect((await w.github.mergePullRequest(w.REPO, pr)).merged).toBe(true);
      await w.host.settle();
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      const told = async (c: DaemonClient, calls: ModelRequest[]) => {
        await c.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text: "what happened to the old trips pull request?",
          source: "text",
        });
        return JSON.stringify(calls.at(-1)?.messages ?? []) + (calls.at(-1)?.system ?? "");
      };
      const prUrl = (await rt.store.task.mustGet(t.id)).pr_url ?? "";
      const check = async (c: DaemonClient, r: RuntimeApp, calls: ModelRequest[]) => {
        expect(await r.store.mergeRecord.forTask(t.id)).toMatchObject({
          state: "merged",
          last_outcome: "merged_on_host",
        });
        // The Overview no longer lists it under the cancelled tasks' pull requests.
        expect(
          (await c.projectPullRequests(project.id)).waiting.find((x) => x.number === pr),
        ).toBeUndefined();
        expect((await c.projectSummary(project.id)).lastSession?.since).toContain(
          `Since then: merged #${pr}.`,
        );
        // What the chat model is told (`# Your files`): merged, not "Left open on GitHub".
        const words = await told(c, calls);
        expect(words).toContain(`Merged: \\"Write trips/old.txt with the old trips\\" ${prUrl}`);
        expect(words).not.toContain("Left open on GitHub");
        expect(words).not.toContain("Closed without merging");
      };
      await check(client, rt, chatCalls);
      const moved = (await rt.store.mergeRecord.forTask(t.id))?.updated_at;
      await settleSessions(rt);
      await rt.close();
      ({ rt, client, chatCalls } = await w.compose());
      await rt.githostWatcher?.pollOnce();
      await w.host.settle();
      // Read once: the poll after the restart does not record it again.
      expect((await rt.store.mergeRecord.forTask(t.id))?.updated_at).toBe(moved);
      await check(client, rt, chatCalls);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
    }
  }, 240_000);
});
