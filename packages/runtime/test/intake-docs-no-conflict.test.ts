import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GitHubHost, GitOps } from "@forerunner/capabilities";
import { docFile, isGuideDoc, renderStandardDoc, STANDARD_DOCS } from "@forerunner/memory";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { TaskStatus } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { requestView } from "../src/daemon/views.ts";
import { docsTasksWrite, SPECIALIST_DOCS } from "../src/loop/task-docs.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { ScriptedProvider, type ScriptReply } from "./helpers.ts";

/**
 * F18 (real project, step P, 10 Dec): the approved plan's docs pull request (#65) drafted
 * docs/testing.md over main's placeholder, and the plan's tests task (#74, the tester, whose
 * instructions say to write docs/testing.md) rewrote the same placeholder on its branch, made
 * from main before #65 was merged. Once the person merged #65, #74 conflicted with main in
 * docs/testing.md: the app had made the conflict itself. The docs pull request now leaves a
 * standard doc that a planned task writes to that task, so the two never touch the same file,
 * whether the docs pull request is merged first, last or never. So does the scaffold's docs pull
 * request that the guide refresh at a session's end opens (the fix's review found it adding
 * docs/testing.md from the template while the tester's pull request was open), and when it
 * updates its open pull request on that pull request's older branch it adds no doc main already
 * has (the recheck found it adding docs/testing.md after the tester's pull request merged). The
 * last block runs every order of the merges and the guide refresh.
 */
const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };
const REPO = { owner: "alice", name: "app" };
const FULL = "alice/app";
const REGISTRY = join(process.cwd(), "evals", "registry");
const roots: string[] = [];
const hosts: FakeGitHost[] = [];
const apps: RuntimeApp[] = [];

afterEach(async () => {
  for (const a of apps.splice(0)) await a.close().catch(() => undefined);
  for (const h of hosts.splice(0)) await h.stop();
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
});

const TESTS_TITLE = "Add node --test tests for the season data";
/** The package.json scripts added to main one by one, each a new fact of the guide's checks. */
const SCRIPTS = ["test", "lint", "build", "format"];
/** docs/testing.md as the tester writes it on a main without the file (`testsTaskDone`). */
const TESTER_TESTING =
  "# Testing\n\n## Commands\n\n`node --test` from the repository root.\n\n## Layers\n\nUnit: kite/test/data.test.js checks the nine lines.\n";

/** The planner's reply, shaped as the real project's: a coder task, the tester's task, docs. */
function proposal(o: { draftsTesting: boolean }) {
  return {
    plan: {
      reason: "planned from the brief",
      milestones: [
        {
          name: "Season page",
          successCriteria: ["The season page lists the club days"],
          targetDate: null,
          tasks: [
            {
              key: "data",
              title: "Save the club days as kite/season-2027.txt",
              outcome: "The nine club-day lines in one file",
              acceptanceCriteria: ["The file has exactly nine non-empty lines"],
              priority: "high",
              specialist: "coder",
            },
            {
              key: "tests",
              title: TESTS_TITLE,
              outcome: "Tests that check the data file",
              acceptanceCriteria: ["`node --test` exits 0 and reports at least one test"],
              priority: "medium",
              specialist: "tester",
            },
          ],
        },
      ],
      tasks: [],
    },
    docs: {
      "docs/overview.md": "# Overview\n\n## Goal\n\nThe club's 2027 season on one page.\n",
      "docs/data.md": "# Data\n\nkite/season-2027.txt holds the club days, one per line.\n",
      "docs/decisions/0001-plain-files.md":
        "# 0001 — Plain files\n\nDate: 2026-03-05\nStatus: accepted\n\n## Context\n\nNo build step.\n",
      ...(o.draftsTesting
        ? {
            "docs/testing.md":
              "# Testing\n\nRun `node --test` from the repository root. Tests never change source files.\n",
          }
        : {}),
    },
    firstSession: {
      summary: "The data first, then its tests.",
      items: [{ key: "data", estimateUsdMicro: 300_000, rationale: "the rest reads it" }],
    },
  };
}

/** A composed daemon on the fake GitHub, with a scripted planner and `alice/app`. */
async function world(o: { mainHasPlaceholder: boolean; draftsTesting: boolean }) {
  const clock = new SimulatedClock("2026-03-05T08:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-intake-docs-conflict-"));
  roots.push(home);
  const host = await FakeGitHost.start({ rootDir: join(home, "host"), clock });
  hosts.push(host);
  host.createUser({ login: "alice", name: "Alice", email: identity.email });
  // Main as the real repository had it: the creation-time scaffold's untouched placeholder.
  const placeholder = renderStandardDoc("docs/testing.md", { name: "App" });
  await host.createRepo({
    owner: "alice",
    name: "app",
    private: true,
    defaultBranch: "main",
    initialFiles: {
      "README.md": "# app\n",
      ...(o.mainHasPlaceholder ? { "docs/testing.md": placeholder } : {}),
    },
  });
  const ghToken = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const github = new GitHubHost({ token: ghToken, baseUrl: host.baseUrl, clock });
  const env = { FORERUNNER_HOME: home, FORERUNNER_MERGE_CHECKS_WAIT_MS: "0" };
  const dirs = appDirs({ env });
  const vault = new MemoryVault();
  await vault.set(SECRET_NAMES.github, ghToken);
  const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
  const replies: ScriptReply[] = [{ text: JSON.stringify(proposal(o)) }];
  const rt = await composeRuntime({
    env,
    dirs,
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
    clock,
    stateUrl,
    vault,
    provider: new ScriptedProvider(replies, clock),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    startServices: false,
  });
  apps.push(rt);
  const { app, token } = createDaemonApp(rt);
  const req = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  const project = await rt.store.project.insert({
    name: "App",
    goal: "The club's season page",
    repos: [FULL],
    settings: { members: [rt.agent.id] },
  });
  const api = async (path: string) => {
    const res = await fetch(`${host.baseUrl}/repos/${FULL}${path}`, {
      headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
    });
    expect(res.ok).toBe(true);
    return res.json() as Promise<unknown>;
  };
  let facts = 0;
  return {
    rt,
    host,
    github,
    project,
    placeholder,
    /** The person approves the plan in the Inbox, with the option the card shows. */
    async approve() {
      const planned = (await (
        await req(`/projects/${project.id}/intake`, { method: "POST", body: "{}" })
      ).json()) as { requestId: string };
      const row = await rt.store.humanRequest.mustGet(planned.requestId);
      const res = await req(`/requests/${row.id}/answer`, {
        method: "POST",
        body: JSON.stringify({
          version: row.version,
          answer: String(requestView(row, null).options[0]),
        }),
      });
      expect(res.status).toBe(200);
      await host.settle();
      const open = await github.listPullRequests(REPO, { state: "open" });
      expect(open).toHaveLength(1);
      return open[0] as (typeof open)[number];
    },
    async prFiles(n: number) {
      return ((await api(`/pulls/${n}/files`)) as { filename: string }[])
        .map((f) => f.filename)
        .sort();
    },
    /**
     * The tester's run, as the PR executor makes it: a branch from main as GitHub has it now
     * (`origin/<base>`, pr-executor), docs/testing.md written as the tester's instructions say
     * (the command under Commands, what the tests cover under Layers), the pull request, the
     * task accepted with its merge record (ADR 0111).
     */
    async testsTaskDone(t: { writesTesting?: boolean } = {}) {
      const task = (await rt.store.task.list({ project_id: project.id } as never)).find(
        (t) => t.title === TESTS_TITLE,
      );
      if (!task) throw new Error("no tests task");
      expect(task.specialist).toBe("tester");
      const wt = join(dirs.worktrees, task.id);
      const git = new GitOps({ cwd: wt, identity, auth: { token: ghToken } });
      await git.clone(host.cloneUrl(FULL));
      const branch = `fr/${task.id.slice(-8)}-add-tests`;
      await git.createBranch(branch, "origin/main");
      const testing = join(wt, "docs", "testing.md");
      const was = o.mainHasPlaceholder ? await readFile(testing, "utf8") : null;
      const commands = "## Commands\n\n`node --test` from the repository root.";
      const layers = "## Layers\n\nUnit: kite/test/data.test.js checks the nine lines.";
      await mkdir(join(wt, "docs"), { recursive: true });
      await mkdir(join(wt, "kite", "test"), { recursive: true });
      if (t.writesTesting !== false)
        writeFileSync(
          testing,
          was
            ? was
                .replace("## Commands\n\nTo be written.", commands)
                .replace("## Layers\n\nUnit, integration, end to end: to be written.", layers)
            : `# Testing\n\n${commands}\n\n${layers}\n`,
        );
      writeFileSync(join(wt, "kite", "test", "data.test.js"), "// nine lines\n");
      await git.commitAll("Add node --test tests for the season data");
      await git.push(branch);
      const pr = await github.createPullRequest(REPO, {
        title: TESTS_TITLE,
        body: "",
        head: branch,
        base: "main",
      });
      await rt.store.task.patch(task.id, {
        status: "done",
        reason: "critic accepted",
        pr_url: pr.htmlUrl,
        branch,
      });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
      });
      return { task, pr };
    },
    /** The person's Merge on the Overview, its merges run to the end. */
    async press(n: number) {
      const answer = await rt.pullRequests.merge(
        await rt.store.project.mustGet(project.id),
        n,
        rt.human.id,
      );
      await rt.pullRequests.idle();
      await host.settle();
      return answer;
    },
    async row(n: number) {
      const view = await rt.pullRequests.view(await rt.store.project.mustGet(project.id));
      return view.waiting.find((r) => r.number === n);
    },
    /**
     * A guide fact changes on main (someone adds a test script to package.json), and a session
     * ends: its status write refreshes this computer's copy, then the guide is refreshed
     * (runner.ts, `docs.refreshGuide`), which opens Forerunner's scaffold docs pull request.
     */
    async testScriptOnMainThenSessionEnd() {
      return this.guideFactOnMainThenSessionEnd();
    },
    /**
     * Each call adds one more script to package.json on main (test, then lint, then build...),
     * a new guide fact each time, then a session ends as above.
     */
    async guideFactOnMainThenSessionEnd() {
      facts += 1;
      const scripts = Object.fromEntries(
        SCRIPTS.slice(0, facts).map((s) => [s, s === "test" ? "node --test" : `echo ${s}`]),
      );
      await host.seedCommit(
        FULL,
        { "package.json": `${JSON.stringify({ name: "app", scripts })}\n` },
        `Add a ${SCRIPTS[facts - 1]} script`,
      );
      const now = await rt.store.project.mustGet(project.id);
      await rt.docs.refreshCopy(now);
      const out = await rt.docs.refreshGuide(await rt.store.project.mustGet(project.id));
      await host.settle();
      return out;
    },
  };
}

describe("F18: the plan's docs pull request never conflicts with a task of the same plan", {
  timeout: 180_000,
}, () => {
  it("the real project's order: the docs pull request leaves docs/testing.md to the tester's task, the person merges it first, then the tests task's pull request merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: true, draftsTesting: true });
    const docsPr = await w.approve();
    // The doc set drafted the rest, and says which doc it left to the task that writes it.
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    expect(await w.prFiles(docsPr.number)).toEqual(
      expect.arrayContaining(["docs/data.md", "docs/overview.md"]),
    );
    expect(docsPr.body).toContain("Left to the tasks that write them: docs/testing.md");
    // The tests task's branch is made before the person merges the docs.
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged", last_outcome: "merged" });
    expect((await w.github.getPullRequest(REPO, pr.number)).merged).toBe(true);
    // Main holds the tester's words, as the next task and the critic read them.
    expect(
      await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? ""),
    ).toContain("`node --test` from the repository root.");
  });

  it("the other order: the tests task's pull request merged first, then the docs pull request merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: true, draftsTesting: true });
    const docsPr = await w.approve();
    const { pr } = await w.testsTaskDone();
    expect((await w.press(pr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, pr.number)).merged).toBe(true);
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.row(docsPr.number))?.merge?.sentence ?? "").not.toMatch(/conflict/);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
  });

  it("main without docs/testing.md and a plan that drafts none: the docs pull request does not add the template the tester's task adds, so the two never both add the file", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    expect(docsPr.body).not.toMatch(/From the templates:[^\n]*docs\/testing\.md/);
    expect(docsPr.body).toContain("Left to the tasks that write them: docs/testing.md");
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged" });
  });

  it("main without docs/testing.md: the guide refresh at a session's end, after the docs pull request merged, opens a docs pull request that does not add docs/testing.md either, so merging it first still leaves the tests task's pull request with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    // A guide fact changed (the test command): the session's end opens the scaffold's own docs
    // pull request for the guide.
    const refreshed = await w.testScriptOnMainThenSessionEnd();
    expect(refreshed.changed).toBe(true);
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    const scaffold = open.find((p) => p.number !== pr.number);
    if (!scaffold) throw new Error("the guide refresh opened no docs pull request");
    expect(refreshed.prUrl).toBe(scaffold.htmlUrl);
    const files = await w.prFiles(scaffold.number);
    expect(files).toContain("AGENTS.md");
    expect(files).not.toContain("docs/testing.md");
    expect(scaffold.body).toContain("Left to the tasks that write them: docs/testing.md");
    // The person merges Forerunner's docs first, as the Overview invites, then the tests task's.
    expect((await w.press(scaffold.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged" });
  });

  it("main without docs/testing.md: the guide's docs pull request is still open when the tests task's pull request merges; the next guide refresh does not add docs/testing.md to it, so it merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    // A session end opens the guide's docs pull request while the tests task's is open.
    const first = await w.guideFactOnMainThenSessionEnd();
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    const scaffold = open.find((p) => p.number !== pr.number);
    if (!scaffold) throw new Error("the guide refresh opened no docs pull request");
    expect(first.prUrl).toBe(scaffold.htmlUrl);
    expect(await w.prFiles(scaffold.number)).toEqual(["AGENTS.md"]);
    // The person merges the tests task's pull request first: main now has the tester's doc.
    expect((await w.press(pr.number)).state).toBe("queued");
    expect(await w.rt.store.mergeRecord.forTask(task.id)).toMatchObject({ state: "merged" });
    // Another guide fact changes on main; the next session's end refreshes the open docs pull
    // request in place. It must not add the template of a doc main already has.
    const second = await w.guideFactOnMainThenSessionEnd();
    expect(second.prUrl).toBe(scaffold.htmlUrl);
    expect(await w.prFiles(scaffold.number)).not.toContain("docs/testing.md");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).mergeable).not.toBe(false);
    const pressed = await w.press(scaffold.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect((await w.row(scaffold.number))?.merge?.sentence ?? "").not.toMatch(/conflict/);
    expect((await w.github.getPullRequest(REPO, scaffold.number)).merged).toBe(true);
    expect(
      await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null),
    ).toBe(TESTER_TESTING);
  });

  it("a tests task merged without writing docs/testing.md leaves it to nobody: the next guide refresh adds it from the template", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone({ writesTesting: false });
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.press(pr.number)).state).toBe("queued");
    expect(await w.rt.store.mergeRecord.forTask(task.id)).toMatchObject({ state: "merged" });
    expect(await w.github.getFile(REPO, "docs/testing.md", "main")).toBeNull();
    const refreshed = await w.testScriptOnMainThenSessionEnd();
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    expect(open).toHaveLength(1);
    expect(refreshed.prUrl).toBe(open[0]?.htmlUrl);
    expect(await w.prFiles(open[0]?.number ?? 0)).toContain("docs/testing.md");
    expect(open[0]?.body).not.toContain("Left to the tasks");
  });
});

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

describe("F18: which standard docs a plan's tasks write", () => {
  it("each specialist's instructions name exactly the standard docs SPECIALIST_DOCS gives it (the tester: docs/testing.md)", () => {
    const files = STANDARD_DOCS.filter((d) => !isGuideDoc(d)).map((d) => docFile(d));
    const dir = join(REGISTRY, "specialists");
    const named: Record<string, string[]> = {};
    for (const name of readdirSync(dir)) {
      const text = readFileSync(join(dir, name, "specialist.md"), "utf8");
      const docs = files.filter((f) => text.includes(`\`${f}\``));
      if (docs.length) named[name] = docs;
    }
    expect(named).toEqual(SPECIALIST_DOCS);
  });

  it("a task names a doc by its path in its title, outcome or criteria; a longer path, another word or a cancelled task does not", () => {
    const task = (o: Partial<Parameters<typeof docsTasksWrite>[0][number]>) => ({
      title: "A task",
      outcome: "done",
      acceptance_criteria: [],
      specialist: "coder",
      status: "ready" as TaskStatus,
      ...o,
    });
    expect(
      docsTasksWrite([
        task({ title: "Add a short note on the season page to README.md" }),
        task({ acceptance_criteria: ["docs/architecture.md names the two modules."] }),
        task({ title: "Keep kite/README.md short" }),
        task({ outcome: "The runbook is current" }),
        task({ title: "Fill docs/data.md", status: "cancelled" }),
      ]),
    ).toEqual(["README.md", "docs/architecture.md"]);
    expect(docsTasksWrite([task({ specialist: "tester" })])).toEqual(["docs/testing.md"]);
    expect(docsTasksWrite([task({ specialist: null })])).toEqual([]);
  });
});
