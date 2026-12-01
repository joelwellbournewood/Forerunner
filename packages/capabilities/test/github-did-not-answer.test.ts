import { ForerunnerError } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { GITHUB_DID_NOT_ANSWER, GitHubHost } from "../src/githost/github.ts";
import { githubDidNotAnswer } from "../src/githost/pr-executor.ts";

/**
 * w8g-github-work, wave 8 (W8f-left-1): GitHub not answering is told apart from an answer that
 * refused. Only the first keeps the work and lets a task wait; a refusal (401, 403, 404) is never
 * read as an outage.
 */
describe("w8g-github-work, wave 8: githubDidNotAnswer (W8f-left-1)", () => {
  it("GitHubHost marks a refused connection with its reason, never the token", async () => {
    const host = new GitHubHost({
      token: "ghp_secret_token_value",
      baseUrl: "http://127.0.0.1:9",
      fetchImpl: () => Promise.reject(new TypeError("fetch failed")),
    });
    const e = await host.getRepo({ owner: "o", name: "r" }).then(
      () => null,
      (err: unknown) => err,
    );
    expect(e).toBeInstanceOf(ForerunnerError);
    expect((e as ForerunnerError).details.reason).toBe(GITHUB_DID_NOT_ANSWER);
    expect(String((e as Error).message)).not.toContain("ghp_secret_token_value");
    expect(githubDidNotAnswer(e)).toBe(true);
  });

  it("reads the API's words and git's network failures; never a refusal or a missing repository", () => {
    const api = (m: string, code: "provider_error" | "provider_auth" = "provider_error") =>
      new ForerunnerError(code, m);
    const git = (m: string) => new ForerunnerError("provider_error", m);
    const cases: [unknown, boolean][] = [
      [api("GitHub API unreachable at http://127.0.0.1:9: connection refused"), true],
      [api("GitHub API at https://api.github.com did not answer in time"), true],
      [
        git(
          "git fetch failed: fatal: unable to access 'http://127.0.0.1:9/o/r.git/': Failed to connect to 127.0.0.1 port 9 after 0 ms: Couldn't connect to server",
        ),
        true,
      ],
      [
        git(
          "git clone failed: fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com",
        ),
        true,
      ],
      [
        git(
          "git push fr/a failed: fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 502",
        ),
        true,
      ],
      [new ForerunnerError("timeout", "git clone timed out after 300000 ms"), true],
      [
        git(
          "git push fr/a failed: remote: Permission to o/r.git denied to bob.\nfatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403",
        ),
        false,
      ],
      [
        git(
          "git fetch failed: fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 404",
        ),
        false,
      ],
      [api("GitHub refused the token", "provider_auth"), false],
      [git("git rebase failed: CONFLICT (content): Merge conflict in a.txt"), false],
      [new Error("something else"), false],
    ];
    expect(cases.map(([e]) => githubDidNotAnswer(e))).toEqual(cases.map(([, want]) => want));
  });
});
