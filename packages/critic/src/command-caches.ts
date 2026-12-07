import { commandCachesIn } from "@forerunner/platform";
import type { ReviewEvidence, ReviewFinding } from "./types.ts";

/**
 * The critic's own finding for a change that holds caches a command left (live-early,
 * W8j-lce-pycache-repo): live, both pull requests of a plan carried `tests/__pycache__/*.pyc`
 * and the critic accepted them, since no rule looked. A task's clone now keeps them out of its
 * commits (`excludeCommandCaches`) and its commands write none (`COMMAND_ENV`); this finding
 * catches one that gets in anyway (`git add -f`, a repository whose `.gitignore` lets one in).
 *
 * A file the change deletes is not counted (its `deleted file mode` in the diff): taking a
 * cache out of a repository is good work, not a finding.
 */
export function cachesInChange(e: Pick<ReviewEvidence, "changedFiles" | "diff">): string[] {
  const deleted = deletedIn(e.diff ?? "");
  return commandCachesIn(e.changedFiles ?? []).filter((f) => !deleted.has(f));
}

/** The paths a unified diff deletes. */
function deletedIn(diff: string): Set<string> {
  const out = new Set<string>();
  const re = /^diff --git a\/(.+?) b\/\1\r?\n(?:old mode .*\r?\n)?deleted file mode /gm;
  for (const m of diff.matchAll(re)) if (m[1]) out.add(m[1]);
  return out;
}

/** The finding: medium, so the change goes back to be fixed before it is accepted. */
export function cachesFinding(caches: readonly string[]): Omit<ReviewFinding, "fingerprint"> {
  const first = caches[0] ?? "";
  const more = caches.length > 1 ? ` and ${caches.length - 1} more` : "";
  return {
    severity: "medium",
    description: `The change holds files a command left behind (caches): ${first}${more}`,
    requiredAction:
      "Take these files out of the change: a test or another command made them, they are not part of the work",
    where: caches.join(", "),
  };
}
