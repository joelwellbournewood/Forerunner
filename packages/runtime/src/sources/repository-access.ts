import type { GitHost, RepoRef } from "@forerunner/capabilities";
import { ForerunnerError } from "@forerunner/platform";
import type { RepositoryAccess } from "./repository-words.ts";

export type { RepositoryAccess } from "./repository-words.ts";

/**
 * w8-shared-repo (W8-repo-1, D-W8-10): this install's GitHub account's access to `ref`, read from
 * GitHub's own answer about it (`GET /repos/:o/:r`, whose `permissions` are the account's role
 * there): `write` pushes, `read` sees it and cannot push, `none` cannot see it (a private
 * repository the account has no role on answers 404, as one that does not exist does), `unknown`
 * when GitHub did not say (it failed or did not answer). Reads only, one call; reading GitHub
 * costs no model money. Never throws.
 */
export async function repositoryAccessOf(host: GitHost, ref: RepoRef): Promise<RepositoryAccess> {
  try {
    const info = await host.getRepo(ref);
    if (!info.permissions) return "unknown";
    return info.permissions.push ? "write" : "read";
  } catch (e) {
    if (e instanceof ForerunnerError && e.code === "not_found") return "none";
    return "unknown";
  }
}
