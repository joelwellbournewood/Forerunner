// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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
 * (what?.md, a:b.txt, CON.txt, README.md beside readme.md), through the UI's client against the
 * real daemon and the stand-in GitHub, which holds such names as GitHub does. Off Windows the
 * daemon applies Windows' rules (`useNameRulesOf`); the clone Git for Windows itself makes is
 * walked on the Windows CI runners by packages/capabilities/test/windows-names-copy.test.ts.
 * Before, Git for Windows checked out none of the files (every file read as deleted in the
 * folder) and a run then committed and pushed from that half-written folder.
 */

const ON_WINDOWS = process.platform === "win32";
/** The names Windows cannot hold, in git's order (README.md is kept, readme.md is not). */
const CANNOT = ["CON.txt", "a:b.txt", "readme.md", "what?.md"];

describe("U-110: a repository with names Windows cannot hold (W8j-wf-wincopy)", () => {
  it("a task on it waits for the person with one sentence naming the files and what to do, with no model call, no folder and nothing pushed; the Files tab says the same of the project's copy", async () => {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-wincopy-"));
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    await host.createRepo({
      owner: "alice",
      name: "winnames",
      private: true,
      defaultBranch: "main",
      initialFiles: {
        "README.md": "# winnames\n",
        "readme.md": "# the same name in other capitals\n",
        "what?.md": "what?\n",
        "a:b.txt": "a and b\n",
        "CON.txt": "a device name\n",
        "site/index.html": "<h1>site</h1>\n",
      },
    });
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    useNameRulesOf(ON_WINDOWS ? null : "windows");
    const composed = await composeWithRolePlayer(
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
    const { rt, client } = composed;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const REPO = { owner: "alice", name: "winnames" };
    const SENTENCE = cannotHoldSentence(CANNOT, "alice/winnames");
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
    } finally {
      useNameRulesOf(null);
      await settleSessions(rt);
      await rt.close();
      await host.stop();
      rmSync(work, { recursive: true, force: true });
    }
  }, 180_000);
});
