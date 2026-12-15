import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, type RunResult } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { GitOps } from "../src/githost/git.ts";
import { lfsPushError } from "../src/githost/lfs.ts";
import { firstPushFailedWords, pushFailedWords, pushFailure } from "../src/githost/push-words.ts";

/**
 * What git prints when a host's pre-receive hook refuses a push, exactly as git writes it to
 * stderr (the host's line is padded with eight spaces when stderr is not a terminal). The shape
 * depends on the machine's git configuration, not on the code: with git's defaults (CI's git
 * 2.56 on Linux and Windows, and git 2.43 here) the host's `remote:` line is the first line;
 * with `push.negotiate=true` (this development container's global config) git prints two lines
 * about the failed negotiation first. The person must read the host's own sentence either way.
 *
 * CI on 193e579 (run 41456492496) found it: `GitOps` reports a failed command as
 * `git push main failed: <stderr>`, so with git's defaults the host's line shared its line with
 * that header, the `remote:` line was not found, and the person was told git's generic
 * "pre-receive hook declined" instead of "This repository is archived and read-only".
 */
const HOST_LINE = "This repository is archived and read-only.";
const TAIL = [
  "To /tmp/fr-pr-Ab12Cd/archived.git",
  " ! [remote rejected] main -> main (pre-receive hook declined)",
  "error: failed to push some refs to '/tmp/fr-pr-Ab12Cd/archived.git'",
  "",
];
const SHAPES: Record<string, string> = {
  "git's defaults (CI's git 2.56)": [`remote: ${HOST_LINE}        `, ...TAIL].join("\n"),
  "push.negotiate=true": [
    "fatal: expected 'acknowledgments', received 'packfile'",
    "warning: push negotiation failed; proceeding anyway with push",
    `remote: ${HOST_LINE}        `,
    ...TAIL,
  ].join("\n"),
  "git's defaults on Windows (CRLF)": [`remote: ${HOST_LINE}        `, ...TAIL].join("\r\n"),
};

/** The error `GitOps.push` throws when git exits 1 with `stderr`: the product's own path. */
async function pushError(stderr: string): Promise<unknown> {
  const cwd = mkdtempSync(join(tmpdir(), "fr-push-words-"));
  mkdirSync(join(cwd, ".git"));
  const git = new GitOps({
    cwd,
    runner: async (): Promise<RunResult> => ({
      code: 1,
      signal: null,
      stdout: "",
      stderr,
      truncated: false,
      timedOut: false,
      durationMs: 1,
    }),
  });
  try {
    await git.push("main");
  } catch (e) {
    return e;
  }
  throw new Error("push did not fail");
}

describe("a push the host refused, in the person's words", () => {
  for (const [shape, stderr] of Object.entries(SHAPES)) {
    it(`names the host's own line, not git's generic reason (${shape})`, async () => {
      const e = await pushError(stderr);
      expect(pushFailure(e)).toEqual({
        kind: "other",
        said: "This repository is archived and read-only",
      });
      expect(firstPushFailedWords("o/archived", e)).toBe(
        'o/archived is empty and Forerunner could not make its first commit: git said "This repository is archived and read-only". Add a README on GitHub, then press Try again.',
      );
      expect(pushFailedWords("o/archived", "fr/1-page", e)).toBe(
        'Forerunner could not push the work to o/archived: git said "This repository is archived and read-only". Press Try again; if it fails again, look at the repository on GitHub.',
      );
    });
  }

  it("a host that says nothing of its own: the reason git puts in brackets", async () => {
    const e = await pushError(TAIL.join("\n"));
    expect(pushFailure(e)).toEqual({ kind: "other", said: "pre-receive hook declined" });
  });

  it("git's progress lines from the host are not the reason", async () => {
    const e = await pushError(
      [
        "warning: push negotiation failed; proceeding anyway with push",
        "remote: Resolving deltas: 100% (2/2), done.        ",
        `remote: error: ${HOST_LINE}        `,
        ...TAIL,
      ].join("\n"),
    );
    expect(pushFailure(e)).toEqual({
      kind: "other",
      said: "This repository is archived and read-only",
    });
  });

  it("no output beyond git's header: git's own first line", async () => {
    const e = await pushError("fatal: the object directory is corrupt\n");
    expect(pushFailure(e)).toEqual({
      kind: "other",
      said: "fatal: the object directory is corrupt",
    });
  });
});

/**
 * polish-words (R-2, R-3): on github.com over HTTPS a push refused for lack of write access, or
 * because the repository is archived, prints the host's line and then git's
 * "fatal: unable to access '<url>': The requested URL returned error: 403". Before, "unable to
 * access" was read first and the person was told GitHub could not be reached; and a host line
 * that starts with a progress word ("Writing to this repository is disabled") was skipped.
 */
describe("polish-words: git's HTTPS refusals (R-2, R-3)", () => {
  const https403 = (hostLine: string) =>
    [
      `remote: ${hostLine}`,
      "fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403",
      "",
    ].join("\n");

  it("a token that may not write: a refusal quoting the host's line, with what to do", async () => {
    const e = await pushError(https403("Permission to o/r.git denied to some-bot."));
    expect(pushFailure(e)).toEqual({
      kind: "refused",
      said: "Permission to o/r.git denied to some-bot",
    });
    expect(pushFailedWords("o/r", "fr/write-the-page", e)).toBe(
      'GitHub refused the push: "Permission to o/r.git denied to some-bot". Check the GitHub token in Settings and o/r on GitHub, then press Try again.',
    );
    expect(firstPushFailedWords("o/r", e)).toBe(
      'o/r is empty and GitHub refused Forerunner\'s first commit: "Permission to o/r.git denied to some-bot". Check the token in Settings, then press Try again.',
    );
  });

  it("an archived repository: a refusal quoting the host's line, never 'could not be reached'", async () => {
    const e = await pushError(https403("This repository was archived so it is read-only."));
    expect(pushFailure(e)).toEqual({
      kind: "refused",
      said: "This repository was archived so it is read-only",
    });
    expect(pushFailedWords("o/r", "fr/write-the-page", e)).not.toMatch(/could not be reached/);
  });

  it("a host line that starts with a progress word is the reason shown (R-3)", async () => {
    const e = await pushError(https403("Writing to this repository is disabled."));
    expect(pushFailure(e)).toEqual({
      kind: "refused",
      said: "Writing to this repository is disabled",
    });
    const local = await pushError(
      ["remote: Writing to this repository is disabled.", ...TAIL].join("\n"),
    );
    expect(pushFailure(local)).toEqual({
      kind: "other",
      said: "Writing to this repository is disabled",
    });
  });

  it("names no task id, and GitHub's own line comes within the row's first 100 characters (C-59 sibling, review of polish-words)", async () => {
    // A task's branch is `fr/<8 hex of its id>-<its title>`; the reason is the Tasks row's
    // "Failed: …" (cut at 100), the drawer and the failed-task card, which name the task.
    // Before: 'Forerunner could not push the branch fr/1a2b3c4d-write-a-short-readme-section to
    // owner/forerunner-sandbox: GitHub refused it: "…' spent the row on the head.
    const branch = "fr/1a2b3c4d-write-a-short-readme-section";
    const repoName = "owner/forerunner-sandbox";
    const refused = await pushError(
      [
        "remote: Permission to owner/forerunner-sandbox.git denied to some-bot.",
        "fatal: unable to access 'https://github.com/owner/forerunner-sandbox.git/': The requested URL returned error: 403",
        "",
      ].join("\n"),
    );
    const words = pushFailedWords(repoName, branch, refused);
    expect(words).toBe(
      'GitHub refused the push: "Permission to owner/forerunner-sandbox.git denied to some-bot". Check the GitHub token in Settings and owner/forerunner-sandbox on GitHub, then press Try again.',
    );
    expect(words.slice(0, 100)).toContain(
      '"Permission to owner/forerunner-sandbox.git denied to some-bot"',
    );
    const unreachable = await pushError(
      "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com\n",
    );
    const local = await pushError(
      ["remote: Writing to this repository is disabled.", ...TAIL].join("\n"),
    );
    const silent = await pushError(
      "fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403\n",
    );
    for (const e of [refused, unreachable, local, silent]) {
      const w = pushFailedWords(repoName, branch, e);
      expect(w).not.toContain("1a2b3c4d");
      expect(w).not.toContain("fr/");
    }
    expect(pushFailedWords(repoName, branch, silent)).toBe(
      "GitHub refused the push to owner/forerunner-sandbox (the token may not write to it, or a rule protects the branch). Check the GitHub token in Settings, then press Try again.",
    );
  });

  it("only a real network failure says GitHub could not be reached", async () => {
    const e = await pushError(
      "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com\n",
    );
    expect(pushFailure(e)).toEqual({ kind: "unreachable" });
    expect(pushFailedWords("o/r", "fr/write-the-page", e)).toBe(
      "Forerunner could not push the work to o/r: GitHub could not be reached. Try again later.",
    );
  });

  // U-108 round 4 (a nit of the round-2 review): a Git LFS upload that failed for a reason
  // git-lfs's last line does not put on the sign-in or the storage (a transfer that ended early:
  // "EOF") no longer sends the person to check the token.
  it("a Git LFS upload that failed names the token and the storage only when git-lfs's line names an HTTP status or a sign-in, access or storage problem", () => {
    const upload = (line: string) =>
      lfsPushError(
        { why: "upload", files: ["logo.bin"] },
        `git push fr/x failed: git lfs push: Uploading LFS objects:   0% (0/1), 0 B | 0 B/s\n${line}`,
        { code: 2 },
      );
    expect(pushFailedWords("o/r", "fr/x", upload("EOF"))).toBe(
      'Forerunner did not push the work to o/r: it could not upload the task\'s files kept in Git LFS (logo.bin); git-lfs said "EOF". Press Try again; if it fails again, look at the repository on GitHub.',
    );
    for (const line of [
      "batch response: Authentication required: Authorization error: https://github.com/o/r.git/info/lfs/objects/batch",
      "Check that you have proper access to the repository",
      "batch response: Fatal error: Server error &{} from HTTP 500",
      "batch response: This repository is over its data quota. Account responsible for LFS bandwidth should purchase more data packs to restore access.",
    ])
      expect(pushFailedWords("o/r", "fr/x", upload(line))).toMatch(
        /; git-lfs said ".+"\. Check the GitHub token in Settings and the repository's Git LFS storage on GitHub, then press Try again\.$/,
      );
  });
});
