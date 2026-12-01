import type { AuthorAssociation, RepoRole } from "@forerunner/capabilities";
import { forerunnerMarker } from "@forerunner/capabilities";
import { describe, expect, it } from "vitest";
import { cachedRoles, isOtherForerunnerPr } from "../src/loop/status-read.ts";

/**
 * w8-feed-tail, wave 8 (W8d-left-2, D-W8-37): the one rule for another Forerunner's pull request
 * of the project, which the Overview's listing and the reader's Waiting for Merge lines share:
 * write access by getRepoPermission grants; the author association and the head repository only
 * pre-filter and never grant.
 */
describe("w8-feed-tail, wave 8: whose pull request it is (W8d-left-2)", () => {
  const project = { id: "01a1a000-0000-7000-8000-00000000c1ab" };
  const repo = { owner: "team", name: "shared" };
  const marked = `Add the footer in footer.html.\n\n${forerunnerMarker({ project: project.id, task: "t-1" })}`;
  const pr = (over: Partial<{ association: AuthorAssociation; headRepo: string | null }> = {}) => ({
    body: marked,
    authorLogin: "ada",
    authorAssociation: over.association ?? ("COLLABORATOR" as AuthorAssociation),
    headRepo: over.headRepo === undefined ? "team/shared" : over.headRepo,
  });
  const role = (r: RepoRole) => async () => r;

  it("write, maintain and admin count, whatever the association says", async () => {
    for (const r of ["write", "maintain", "admin"] as const)
      for (const a of ["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR"] as const)
        expect(await isOtherForerunnerPr(project, pr({ association: a }), repo, role(r))).toBe(
          true,
        );
  });

  it("read, triage, none and a refused read do not count, whatever the association says", async () => {
    for (const a of ["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR"] as const) {
      for (const r of ["read", "triage", "none"] as const)
        expect(await isOtherForerunnerPr(project, pr({ association: a }), repo, role(r))).toBe(
          false,
        );
      const refused = async (): Promise<RepoRole> => {
        throw new Error("403");
      };
      expect(await isOtherForerunnerPr(project, pr({ association: a }), repo, refused)).toBe(false);
    }
  });

  it("a NONE author and a fork head are dropped before the permission read; a head branch of the repository grants nothing", async () => {
    const asked: string[] = [];
    const roleOf = async (login: string): Promise<RepoRole> => {
      asked.push(login);
      return "write";
    };
    expect(await isOtherForerunnerPr(project, pr({ association: "NONE" }), repo, roleOf)).toBe(
      false,
    );
    expect(
      await isOtherForerunnerPr(project, pr({ headRepo: "mallory/shared" }), repo, roleOf),
    ).toBe(false);
    expect(await isOtherForerunnerPr(project, pr({ headRepo: null }), repo, roleOf)).toBe(false);
    expect(asked).toEqual([]);
    // The repository's own branch and a COLLABORATOR association: still the read decides.
    expect(await isOtherForerunnerPr(project, pr(), repo, role("read"))).toBe(false);
    // Marks of another project, or no task mark: never.
    const other = { ...pr(), body: forerunnerMarker({ project: "another", task: "t-1" }) };
    expect(await isOtherForerunnerPr(project, other, repo, roleOf)).toBe(false);
  });

  it("the role reader asks once per login per read and fails closed", async () => {
    let calls = 0;
    const roles = cachedRoles(async (login) => {
      calls++;
      if (login === "carol") throw new Error("refused");
      return "write";
    });
    expect(await roles("Ada")).toBe("write");
    expect(await roles("ada")).toBe("write");
    expect(await roles("carol")).toBe("none");
    expect(calls).toBe(2);
  });
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-61): the head repository's pre-filter tells a fork from the
 * same repository under a new name. Before, every pull request whose head repository's full name
 * differed from the stored name was dropped, so after a rename or a transfer (GitHub redirects the
 * old name) every pull request of the other Forerunner left the Overview and the reader.
 */
describe("w8f-feed-tail, wave 8: a renamed repository keeps the other's pull requests (W8e-left-61)", () => {
  const project = { id: "01a1a000-0000-7000-8000-00000000c1ab" };
  const stored = { owner: "team", name: "shared" };
  const body = `Add the footer in footer.html.\n\n${forerunnerMarker({ project: project.id, task: "t-1" })}`;
  const write = async (): Promise<RepoRole> => "write";
  const pr = (headRepo: string | null, headRepoId: number | null, baseRepoId: number | null) => ({
    body,
    authorLogin: "ada",
    authorAssociation: "COLLABORATOR" as AuthorAssociation,
    headRepo,
    headRepoId,
    baseRepoId,
  });

  it("renamed (team/site) or transferred (acme/shared): the head's id is the base's, so it counts", async () => {
    expect(await isOtherForerunnerPr(project, pr("team/site", 1001, 1001), stored, write)).toBe(
      true,
    );
    expect(await isOtherForerunnerPr(project, pr("acme/shared", 1001, 1001), stored, write)).toBe(
      true,
    );
  });

  it("a fork, even one named as the stored repository, has its own id and is dropped before the permission read; a gone head too", async () => {
    const asked: string[] = [];
    const roleOf = async (login: string): Promise<RepoRole> => {
      asked.push(login);
      return "write";
    };
    expect(
      await isOtherForerunnerPr(project, pr("mallory/shared", 2002, 1001), stored, roleOf),
    ).toBe(false);
    expect(await isOtherForerunnerPr(project, pr("team/shared", 2002, 1001), stored, roleOf)).toBe(
      false,
    );
    expect(await isOtherForerunnerPr(project, pr(null, null, 1001), stored, roleOf)).toBe(false);
    expect(asked).toEqual([]);
  });

  it("without ids (a host that does not say them) the stored name decides, as before", async () => {
    const noIds = (headRepo: string | null) => ({
      body,
      authorLogin: "ada",
      authorAssociation: "COLLABORATOR" as AuthorAssociation,
      headRepo,
    });
    expect(await isOtherForerunnerPr(project, noIds("team/shared"), stored, write)).toBe(true);
    expect(await isOtherForerunnerPr(project, noIds("team/site"), stored, write)).toBe(false);
  });
});
