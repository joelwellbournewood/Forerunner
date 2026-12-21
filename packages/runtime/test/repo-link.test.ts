import { describe, expect, it } from "vitest";
import { repositoryNameOf } from "../src/conversation/project-facts.ts";
import { projectRepository } from "../src/daemon/pull-requests.ts";
import { statusRepoOf } from "../src/loop/status-board.ts";
import { repoRefOf } from "../src/session/intake.ts";
import { isFolderLink, repositoryOfLink } from "../src/sources/locators.ts";

/**
 * U-115 (R0-15): a project linked to a folder on the computer keeps the folder's path in
 * `repos[0]`, the field a repository's `owner/name` or web address is kept in (New project's
 * "Repository link"). The intake read the path's last two folders as a repository
 * (`/home/frp/fr4-work/watch-check` became `fr4-work/watch-check`), and with a GitHub token the
 * plan check and the docs pull request asked api.github.com about that made-up repository with
 * the token. Every reader that turns a project's link into a repository on GitHub follows one
 * rule: a folder in any system's form names no repository; a repository's name or address names
 * the repository New project's link check accepted.
 */

/** Folders on a computer, in the forms a person's link can take on Linux, macOS and Windows. */
const FOLDERS = [
  "/home/frp/fr4-work/watch-check",
  "/home/frp/fr4-work/watch-check/",
  "/home/frp/watch-check",
  // Two parts only: `owner/name` in form once the leading slash is dropped.
  "/srv/site",
  "/Users/me/Code/watch-check",
  "C:/Users/me/fr4-work/watch-check",
  "C:/Users/me/fr4-work/watch-check/",
  "c:/fr4-work/watch-check",
  "C:\\Users\\me\\fr4-work\\watch-check",
  "C:\\Users\\me\\fr4-work\\watch-check\\",
  "\\\\server\\share\\fr4-work\\watch-check",
  "//server/share/fr4-work/watch-check",
  "file:///home/frp/fr4-work/watch-check",
  "file:///C:/Users/me/fr4-work/watch-check",
  "file://localhost/home/frp/fr4-work/watch-check",
  "~/fr4-work/watch-check",
  "./fr4-work/watch-check",
  "../fr4-work/watch-check",
];

/** A repository's spellings New project accepts, and the repository each names. */
const REPOSITORIES: [string, { owner: string; name: string }][] = [
  ["o/site", { owner: "o", name: "site" }],
  ["o/site.git", { owner: "o", name: "site" }],
  ["https://github.com/o/site", { owner: "o", name: "site" }],
  ["https://github.com/o/site.git", { owner: "o", name: "site" }],
  ["https://github.com/o/site/", { owner: "o", name: "site" }],
  ["git@github.com:o/site.git", { owner: "o", name: "site" }],
  ["ssh://git@github.com/o/site.git", { owner: "o", name: "site" }],
  ["github.com/o/site", { owner: "o", name: "site" }],
  // A page under the repository as a browser shows it (d1109-onerepo-link accepts it as o/site).
  ["https://github.com/o/site/tree/main", { owner: "o", name: "site" }],
  // A company GitHub server's address (U-108).
  ["https://ghe.example.test/acme/service.git", { owner: "acme", name: "service" }],
  // A managed user's repository on an enterprise: the login ends in `_` and the short code.
  ["alice_acme/site", { owner: "alice_acme", name: "site" }],
  ["https://github.com/alice_acme/site.git", { owner: "alice_acme", name: "site" }],
  // An older account's login that ends in a hyphen (GitHub took such logins once). New project's
  // link check refuses it, but the Data tab's import adds it to the project as `owner/name`, and
  // the readers before the one rule took it.
  ["old-account-/site", { owner: "old-account-", name: "site" }],
  ["https://github.com/old-account-/site.git", { owner: "old-account-", name: "site" }],
];

describe("U-115: a project's link names a repository on GitHub only when it is one (R0-15)", () => {
  it.each(FOLDERS)("the intake reads the folder %s as no repository", (link) => {
    expect(repoRefOf(link)).toBeNull();
  });

  it.each(REPOSITORIES)("the intake reads %s as its repository", (link, repo) => {
    expect(repoRefOf(link)).toEqual(repo);
  });

  it("the intake reads no link as no repository", () => {
    expect(repoRefOf(undefined)).toBeNull();
    expect(repoRefOf("")).toBeNull();
    expect(repoRefOf("   ")).toBeNull();
  });

  it.each(FOLDERS)(
    "the status issue, the chat's facts and the Overview's pull requests read the folder %s as no repository",
    (link) => {
      const project = { repos: [link] };
      expect(statusRepoOf(project)).toBeNull();
      expect(repositoryNameOf(project)).toBeNull();
      expect(projectRepository(project)).toBeNull();
    },
  );

  it.each(REPOSITORIES)(
    "the status issue, the chat's facts and the Overview's pull requests read %s as its repository",
    (link, repo) => {
      const project = { repos: [link] };
      expect(statusRepoOf(project)).toEqual(repo);
      expect(repositoryNameOf(project)).toBe(`${repo.owner}/${repo.name}`);
      expect(projectRepository(project)?.fullName).toBe(`${repo.owner}/${repo.name}`);
    },
  );

  it.each(FOLDERS)("the one rule reads %s as a folder that names no repository", (link) => {
    expect(isFolderLink(link)).toBe(true);
    expect(repositoryOfLink(link)).toBeNull();
  });

  // A dot is in no GitHub login, so `github.com/site` is no `owner/name` (the readers before the
  // one rule took `github.com` as the owner).
  it.each(["github.com/site", "a.b/site", "site", "https://github.com/o"])(
    "the one rule reads %s as neither a folder nor a repository",
    (link) => {
      expect(isFolderLink(link)).toBe(false);
      expect(repositoryOfLink(link)).toBeNull();
    },
  );

  it.each(REPOSITORIES)(
    "the one rule reads %s as no folder and as its repository",
    (link, repo) => {
      expect(isFolderLink(link)).toBe(false);
      expect(repositoryOfLink(link)).toEqual(repo);
    },
  );
});
