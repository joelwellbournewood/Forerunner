// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  appDirs,
  cannotHoldSentence,
  join,
  SystemClock,
  useNameRulesOf,
} from "@forerunner/platform";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * U-110 (W8j-wf-wincopy): a project whose repository holds names Windows cannot hold as files
 * (what?.md, ab:c.txt, CON.txt, README.md beside readme.md), through the UI's client against the
 * real daemon and the stand-in GitHub, which holds such names as GitHub does. Not a:b.txt: Git for
 * Windows reads a path that starts with one character and a colon as a drive and refuses it in the
 * stand-in's index too, so the stand-in refuses it on every computer (CI on 4775831f). Off Windows the
 * daemon applies Windows' rules (`useNameRulesOf`); the clone Git for Windows itself makes is
 * walked on the Windows CI runners by packages/capabilities/test/windows-names-copy.test.ts.
 * Before, Git for Windows checked out none of the files (every file read as deleted in the
 * folder) and a run then committed and pushed from that half-written folder. Review of U-110:
 * the record of a copy never made across a restart and its removal once the names are renamed
 * (the walk's step 7: the card's Try again, then Start), and a merge that brings such a name to
 * a copy that exists.
 */

const ON_WINDOWS = process.platform === "win32";
/** The names Windows cannot hold, in git's order (README.md is kept, readme.md is not). */
const CANNOT = ["CON.txt", "ab:c.txt", "readme.md", "what?.md"];

/** One home over the stand-in GitHub with alice/winnames holding `initialFiles`. */
async function winWorld(initialFiles: Record<string, string>) {
  const work = mkdtempSync(join(tmpdir(), "fr-ui-real-wincopy-"));
  const clock = new SystemClock();
  const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
  host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
  await host.createRepo({
    owner: "alice",
    name: "winnames",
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
  /** The daemon on this home (again after a restart: the same home, store and vault). */
  const compose = () =>
    composeWithRolePlayer(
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
          timezone: "Europe/Zurich",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      },
    );
  const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
  return { work, host, home, github, compose };
}

const FULL = "alice/winnames";
const REPO = { owner: "alice", name: "winnames" };

describe("U-110: a repository with names Windows cannot hold (W8j-wf-wincopy)", () => {
  it("a task on it waits for the person with one sentence naming the files and what to do, with no model call, no folder and nothing pushed; the Files tab says the same of the project's copy, also after a restart; once the names are renamed on GitHub, the card's Try again and a Start run the task and the copy is made", async () => {
    const w = await winWorld({
      "README.md": "# winnames\n",
      "readme.md": "# the same name in other capitals\n",
      "what?.md": "what?\n",
      "ab:c.txt": "ab and c\n",
      "CON.txt": "a device name\n",
      "site/index.html": "<h1>site</h1>\n",
    });
    const { host, github, home, work } = w;
    useNameRulesOf(ON_WINDOWS ? null : "windows");
    let composed = await w.compose();
    let { rt, client } = composed;
    const SENTENCE = cannotHoldSentence(CANNOT, FULL);
    try {
      const project = await client.createProject({
        name: "Windows names",
        goal: "A contact page",
        repos: ["alice/winnames"],
      });
      const branchesBefore = (await github.listBranches(REPO)).map((b) => b.name);
      const task = await client.createTask(project.id, {
        title: "Add site/contact.html with the club's address",
        outcome: "site/contact.html gives the club's address",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);

      // The task waits for the person, with the one sentence; nothing was paid or pushed.
      const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
      expect(row?.status).toBe("needs_human");
      expect(composed.specialistCalls).toHaveLength(0);
      expect(composed.criticCalls).toHaveLength(0);
      const said = (await client.sessionEvents(id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text)
        .join("\n");
      // The log says the first sentence (the names); the Inbox card has the rest.
      expect(said).toContain(
        `"Add site/contact.html with the club's address" could not run: ${SENTENCE.split(". ")[0]} (Inbox).`,
      );
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      expect(JSON.stringify(card)).toContain(SENTENCE);
      expect(said).not.toMatch(/invalid path|checkout failed|fatal:/);
      expect((await github.listBranches(REPO)).map((b) => b.name)).toEqual(branchesBefore);
      expect((await github.listPullRequests(REPO, { state: "all" })).map((p) => p.title)).toEqual(
        [],
      );
      expect(host.requests().filter((r) => /git-receive-pack/.test(r.path))).toEqual([]);
      // No folder with a half-written checkout is left on this computer.
      const worktrees = join(home, "worktrees");
      const withGit = (dir: string): string[] =>
        existsSync(dir)
          ? readdirSync(dir, { withFileTypes: true })
              .filter((d) => d.isDirectory())
              .flatMap((d) =>
                existsSync(join(dir, d.name, ".git")) ? [d.name] : withGit(join(dir, d.name)),
              )
          : [];
      expect(withGit(worktrees)).toEqual([]);

      // The Files tab says the same of the project's copy: none made, why, and what to do.
      await eventually(
        async () => (await client.projectFiles(project.id)).copy?.stopped?.reason === "names",
        "the Files tab to say why there is no copy",
        async () => JSON.stringify((await client.projectFiles(project.id)).copy),
        15_000,
      );
      expect((await client.projectFiles(project.id)).copy).toMatchObject({
        updatedAt: null,
        stopped: { reason: "names", files: CANNOT, line: SENTENCE },
      });

      // Review of U-110 (rule 4): the record of the copy never made (beside the copy's folder,
      // which is not there) is kept across a restart.
      const record = join(home, "worktrees", "docs", `${project.id}.cannot-hold.json`);
      expect(existsSync(record), record).toBe(true);
      await settleSessions(rt);
      await rt.close();
      composed = await w.compose();
      ({ rt, client } = composed);
      expect((await client.projectFiles(project.id)).copy).toMatchObject({
        updatedAt: null,
        stopped: { reason: "names", files: CANNOT, line: SENTENCE },
      });
      const again = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      expect(again?.id).toBe(card?.id);
      expect(again?.options).toEqual(["Try again", "Cancel task"]);

      // The person renames the names on GitHub (U-110's Check in the app, step 7): CON.txt
      // becomes notes.txt; the other three go. The watcher's read of main makes the copy.
      await host.seedCommit(
        FULL,
        {
          "CON.txt": null,
          "notes.txt": "a device name\n",
          "readme.md": null,
          "what?.md": null,
          "ab:c.txt": null,
        },
        "Rename what Windows cannot hold",
        "main",
      );
      await rt.githostWatcher?.pollOnce();
      await eventually(
        async () => (await client.projectFiles(project.id)).copy?.stopped === undefined,
        "the copy to be made once the names are gone",
        async () => JSON.stringify((await client.projectFiles(project.id)).copy),
        15_000,
      );
      const files = await client.projectFiles(project.id);
      expect(files.copy?.updatedAt).toBeTruthy();
      expect(files.entries.map((e) => e.path)).toEqual(
        expect.arrayContaining(["README.md", "notes.txt", "site/index.html"]),
      );
      expect(existsSync(record), "the record goes once the copy is made").toBe(false);

      // The card's Try again (rule 7: it leads to a run): it prepares the task; Start runs it.
      const sessionsBefore = (await client.sessions({ projectId: project.id })).length;
      await client.answerRequest(again?.id ?? "", {
        version: again?.version ?? 0,
        answer: again?.options[0] ?? "",
      });
      expect((await client.sessions({ projectId: project.id })).length).toBe(sessionsBefore);
      const restarted = await client.startSession({ agentId, projectId: project.id });
      expect(restarted.result).toBe("started");
      const second = restarted.session?.id ?? "";
      await eventually(
        async () => (await client.session(second)).status !== "running",
        "the session after Try again to end (at least 60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      expect(composed.specialistCalls.length, "the task ran").toBeGreaterThan(0);
      const ran = (await client.tasks(project.id)).find((t) => t.id === task.id);
      expect(ran?.status).toBe("done");
      // The task's one pull request (beside it, the docs pull request a new copy brings).
      const titles = (await github.listPullRequests(REPO, { state: "all" })).map((p) => p.title);
      expect(titles.filter((t) => t === task.title)).toHaveLength(1);
    } finally {
      useNameRulesOf(null);
      await settleSessions(rt);
      await rt.close();
      await host.stop();
      rmSync(work, { recursive: true, force: true });
    }
  }, 180_000);
  it("a merge on GitHub that brings a name Windows cannot hold to a copy that exists stops the copy with the name and what to do, keeps the time of its last update, says the same after a restart, and follows again once the name is renamed (R-copystuck)", async () => {
    const w = await winWorld({ "README.md": "# winnames\n", "site/index.html": "<h1>site</h1>\n" });
    useNameRulesOf(ON_WINDOWS ? null : "windows");
    let { rt, client } = await w.compose();
    try {
      const project = await client.createProject({
        name: "Windows names later",
        goal: "A contact page",
        repos: [FULL],
      });
      // The watcher's read of main brings this computer's copy to it.
      await rt.githostWatcher?.pollOnce();
      await eventually(
        async () => Boolean((await client.projectFiles(project.id)).copy?.updatedAt),
        "the copy to be made",
        async () => JSON.stringify((await client.projectFiles(project.id)).copy),
        15_000,
      );
      const first = await client.projectFiles(project.id);
      expect(first.copy?.stopped).toBeUndefined();
      const folder = first.folder ?? "";

      // A merge on GitHub brings ab:c.txt to main.
      await w.host.seedCommit(FULL, { "ab:c.txt": "ab and c\n" }, "Add the notes", "main");
      await rt.githostWatcher?.pollOnce();
      const line =
        "Windows cannot hold ab:c.txt: rename it in the repository and the copy follows again. Windows refuses a name it keeps, such as CON, a name with a character such as : or ?, and two names that differ only in capitals.";
      const stuck = await client.projectFiles(project.id);
      expect(stuck.copy?.stopped).toEqual({ reason: "names", files: ["ab:c.txt"], line });
      expect(stuck.copy?.updatedAt).toBe(first.copy?.updatedAt);
      expect(stuck.entries.map((e) => e.path)).not.toContain("ab:c.txt");
      // Listed, not probed: on Windows "ab:c.txt" names the stream c.txt of a file "ab", so a
      // stray write there lists as "ab" (review of the CI fix on 4775831f).
      const listed = readdirSync(folder);
      expect(listed).not.toContain("ab:c.txt");
      expect(listed).not.toContain("ab");

      // The same after a restart: the copy's record holds it.
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await w.compose());
      const kept = await client.projectFiles(project.id);
      expect(kept.copy?.stopped).toEqual({ reason: "names", files: ["ab:c.txt"], line });
      expect(kept.copy?.updatedAt).toBe(first.copy?.updatedAt);

      // Renamed on GitHub: the next read of main brings the copy along again.
      await w.host.seedCommit(
        FULL,
        { "ab:c.txt": null, "ab-c.txt": "ab and c\n" },
        "Rename the notes",
        "main",
      );
      await rt.githostWatcher?.pollOnce();
      const after = await client.projectFiles(project.id);
      expect(after.copy?.stopped).toBeUndefined();
      expect(after.copy?.updatedAt).not.toBe(first.copy?.updatedAt);
      expect(after.entries.map((e) => e.path)).toContain("ab-c.txt");
      expect(readFileSync(join(folder, "ab-c.txt"), "utf8")).toBe("ab and c\n");
    } finally {
      useNameRulesOf(null);
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 120_000);
});
