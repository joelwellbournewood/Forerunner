import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { type GitHost, MemoryGitHost } from "@forerunner/capabilities";
import { ForerunnerError, join, Logger, type LogRecord } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import {
  MERGE_PRESS_LOST_FILE,
  mergePressLostSentence,
  ProjectPullRequests,
} from "../src/daemon/pull-requests.ts";
import { type LoopWorld, loopWorld } from "./loop-helpers.ts";

/**
 * C-56 (phase C leftover, merge-in-app): the Overview's pull-request block said "GitHub did not
 * answer, so the pull requests are not listed (<error text>). Try again later." for every
 * failure, the raw error in parentheses, and said it too when no GitHub token was saved, where
 * GitHub was never asked. Each case now has its own sentence, never the raw error, which goes
 * to the log; no token and a refused token say what fixes it (the Overview adds Connect GitHub).
 */
const worlds: LoopWorld[] = [];
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
});

async function world() {
  const w = await loopWorld({ replies: [] });
  worlds.push(w);
  await w.store.project.patch(w.project, { repos: ["o/app"] });
  return { w, project: await w.store.project.mustGet(w.project) };
}

/** A host whose list of pull requests fails with `error`. */
function failing(error: Error): GitHost {
  const host = new MemoryGitHost("alice");
  return new Proxy(host, {
    get(target, prop, receiver) {
      if (prop === "listPullRequests") return async () => Promise.reject(error);
      return Reflect.get(target, prop, receiver);
    },
  });
}

describe("the Overview's pull requests say why they are not listed, in words (C-56)", () => {
  it("no token: GitHub is not asked, and the words say to add one", async () => {
    const { w, project } = await world();
    let asked = 0;
    const host = new Proxy(new MemoryGitHost("alice"), {
      get(target, prop, receiver) {
        if (prop === "listPullRequests")
          return async () => {
            asked += 1;
            return [];
          };
        return Reflect.get(target, prop, receiver);
      },
    });
    const view = await new ProjectPullRequests({
      store: w.store,
      host,
      hasToken: async () => false,
    }).view(project);
    expect(view).toMatchObject({
      error: "Add a GitHub token in Settings to see the pull requests.",
      errorKind: "no_token",
      waiting: [],
    });
    expect(asked).toBe(0);
  });

  it("a refused token, a token without access and a silent GitHub each have their sentence; the raw error is in the log only", async () => {
    const { w, project } = await world();
    const cases: [Error, string, string][] = [
      [
        new ForerunnerError("provider_auth", "GET /repos/o/app/pulls -> 401: Bad credentials"),
        "GitHub refused the saved token, so the pull requests are not listed: save a new one in Settings.",
        "refused",
      ],
      [
        new ForerunnerError("not_found", "GET /repos/o/app/pulls -> 404: Not Found"),
        "The saved GitHub token cannot read o/app: give it access to the repository, or save another one in Settings.",
        "refused",
      ],
      [
        new ForerunnerError("provider_error", "fetch failed: ECONNRESET 140.82.112.6:443"),
        "GitHub did not answer, so the pull requests are not listed. Try again later.",
        "unreachable",
      ],
    ];
    const logged: string[] = [];
    const off = Logger.addSink((rec: LogRecord) => {
      if (rec.scope === "pull-requests") logged.push(JSON.stringify(rec.data ?? {}));
    });
    try {
      for (const [error, sentence, kind] of cases) {
        const view = await new ProjectPullRequests({
          store: w.store,
          host: failing(error),
          hasToken: async () => true,
        }).view(project);
        expect(view).toMatchObject({ error: sentence, errorKind: kind, waiting: [] });
        expect(view.error).not.toContain(error.message);
      }
    } finally {
      off();
    }
    expect(logged.join("\n")).toContain("ECONNRESET");
  });
});

describe("w15-merge, wave 15", () => {
  it("a press on a row whose branch rules block the merge is refused with the rule's words, also while its record waits for the task's folder (W15-05 fix-up)", async () => {
    // The review: the folder's wait let the press past the rule's refusal (the approval was
    // kept and the answer was the folder's sentence), and the merge step met the rule later.
    const { w, project } = await world();
    const host = new MemoryGitHost("alice");
    const repo = { owner: "o", name: "app" };
    await host.createRepo({ ...repo, private: true });
    const pr = await host.createPullRequest(repo, {
      title: "Add the footer",
      body: "",
      head: "fr/footer",
      base: "main",
    });
    host.setBranchRules(repo, "main", { requiredApprovals: 1 });
    const dep = await w.addTask("Add the page");
    const added = await w.addTask("Add the footer");
    await w.store.task.restoreStatus(added.id, added.version, "done", "accepted", {
      agentId: w.alice,
    });
    await w.store.task.patch(added.id, { branch: "fr/footer", pr_url: pr.htmlUrl });
    const pinned = await w.store.mergeRecord.pin({
      task_id: added.id,
      project_id: w.project,
      agent_id: w.alice,
      pr_number: pr.number,
      pr_url: pr.htmlUrl,
      reviewed_head_sha: pr.head.sha,
      author_agent: w.alice,
    });
    await w.store.mergeRecord.move(pinned.id, "left_to_you", {
      last_outcome: "owed_folder_changes",
      sentence: `#${pr.number} waits for changes left in its task's folder: take them out or redo the task.`,
    });
    await w.store.mergeRecord.oweRebuild(added.id, dep.id);
    const approved: string[] = [];
    const prs = new ProjectPullRequests({
      store: w.store,
      host,
      merge: {
        approveInOrder: async (chain) => {
          approved.push(...chain.map((t) => t.id));
          return [];
        },
        mergeApproved: async () => [],
        mergeAsIs: async () => {
          throw new Error("not a docs pull request");
        },
      },
    });
    const answer = await prs.merge(project, pr.number, w.human);
    await prs.idle();
    expect(answer).toMatchObject({
      state: "refused",
      sentence:
        "This repository needs an approving review before merging, and GitHub does not let you approve your own pull request: merge it on GitHub once someone else approved it.",
    });
    expect(approved).toEqual([]);
  });
});

describe("U-112 fixup (W8j-mgsk-mergehang): a Merge press Quit cut is said on its row after the restart", () => {
  it("a press refused while Forerunner runs keeps nothing; one refused while Quit waits keeps its line (GitHub's silence named, else not) across a new instance on the same files, until Merge is pressed again or the pull request is no longer open", async () => {
    const { w, project } = await world();
    const projectsRoot = await mkdtemp(join(tmpdir(), "fr-press-lost-"));
    const host = new MemoryGitHost("alice");
    const repo = { owner: "o", name: "app" };
    await host.createRepo({ ...repo, private: true });
    const pr = await host.createPullRequest(repo, {
      title: "Add the footer",
      body: "",
      head: "fr/footer",
      base: "main",
    });
    const task = await w.addTask("Add the footer");
    await w.store.task.restoreStatus(task.id, task.version, "done", "accepted", {
      agentId: w.alice,
    });
    await w.store.task.patch(task.id, { branch: "fr/footer", pr_url: pr.htmlUrl });
    // GitHub does not answer the listing while `silent` holds.
    let silent = false;
    const listing = new Proxy(host, {
      get(target, prop, receiver) {
        if (prop === "listPullRequests")
          return async (...args: Parameters<GitHost["listPullRequests"]>) => {
            if (silent)
              throw new ForerunnerError(
                "provider_error",
                "GitHub API at https://api.github.com did not answer in time",
                { retryable: true },
              );
            return target.listPullRequests(...args);
          };
        return Reflect.get(target, prop, receiver);
      },
    });
    const approved: string[] = [];
    const port = {
      approveInOrder: async (chain: readonly { id: string }[]) => {
        approved.push(...chain.map((t) => t.id));
        return [];
      },
      mergeApproved: async () => [],
      mergeAsIs: async () => {
        throw new Error("not a docs pull request");
      },
    };
    let closing = false;
    const open = (o: { merge?: boolean } = {}) =>
      new ProjectPullRequests({
        store: w.store,
        host: listing,
        projectsRoot,
        closing: () => closing,
        ...(o.merge === false ? {} : { merge: port as never }),
      });
    const rowOf = async (p: ProjectPullRequests) =>
      (await p.view(project)).waiting.find((r) => r.number === pr.number)?.merge;
    const lostFile = join(projectsRoot, project.id, MERGE_PRESS_LOST_FILE);
    try {
      // Refused while Forerunner runs: the person read the answer; nothing is kept.
      silent = true;
      expect(await open().merge(project, pr.number, w.human)).toMatchObject({
        state: "refused",
        sentence: "GitHub did not answer, so the pull requests are not listed. Try again later.",
      });
      silent = false;
      expect(await rowOf(open())).toMatchObject({ state: "ready", canMerge: true, sentence: null });
      expect(existsSync(lostFile)).toBe(false);
      // Refused while Quit waits: kept, and said by the next start's instance.
      closing = true;
      silent = true;
      expect((await open().merge(project, pr.number, w.human)).state).toBe("refused");
      closing = false;
      silent = false;
      expect(await rowOf(open())).toEqual({
        state: "left_to_you",
        canMerge: true,
        sentence: mergePressLostSentence(true),
        first: [],
      });
      expect(mergePressLostSentence(true)).toBe(
        "The Merge you pressed before quitting did not go through: GitHub did not answer. Press Merge again.",
      );
      // A refusal that is not GitHub's silence keeps the line without it.
      closing = true;
      expect((await open({ merge: false }).merge(project, pr.number, w.human)).state).toBe(
        "refused",
      );
      closing = false;
      expect((await rowOf(open()))?.sentence).toBe(
        "The Merge you pressed before quitting did not go through. Press Merge again.",
      );
      // Pressed again: the line goes at the press.
      const again = open();
      expect(await again.merge(project, pr.number, w.human)).toMatchObject({ state: "queued" });
      await again.idle();
      expect(approved).toEqual([task.id]);
      expect(existsSync(lostFile)).toBe(false);
      // Kept again, then the pull request is closed on GitHub: the next listing drops the line.
      closing = true;
      silent = true;
      await open().merge(project, pr.number, w.human);
      closing = false;
      silent = false;
      expect(existsSync(lostFile)).toBe(true);
      await host.updatePullRequest(repo, pr.number, { state: "closed" });
      expect(await rowOf(open())).toBeUndefined();
      expect(existsSync(lostFile)).toBe(false);
    } finally {
      await rm(projectsRoot, { recursive: true, force: true });
    }
  });
});
