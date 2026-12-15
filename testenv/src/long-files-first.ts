import { relative } from "node:path"; // path-ok: vitest.config.ts loads this through vite's config bundler, which leaves @forerunner/platform to plain Node
import { BaseSequencer, type TestSpecification } from "vitest/node";

/**
 * The unit files that take longest, with the seconds each took on windows-latest in CI run
 * 49380677015 (2d9dab5f, 2026-12-14; testing.md, "The CI jobs and why they are split"): every
 * file of 100 s or more there. `intake-docs-orders-added.test.ts` and
 * `intake-docs-orders-pushed.test.ts` were one file then (1282.7 s); the two figures are its two
 * describes' shares, the sums of the case times vitest printed under that file in the log.
 * `dependent-branches-merge.test.ts`, `dependent-branches-merge-github.test.ts` and
 * `dependent-branches-merge-wave15.test.ts` were one file until 2026-12-15 (1374.0 s in that run);
 * their three figures are read from CI run 49549365505 (c0f4b8ab, 2026-12-15; testing.md,
 * "Windows unit 3 of 3 split"), where the one file took 2310.1 s: for each, the sum of the case
 * times vitest printed under that file for the describes it holds now. That run's runner was
 * slower: the ten other entries took 1.05 to 2.15 times their seconds here (median 1.66). Only the
 * order inside a shard reads these seconds; at that run's own, only shard 2's order would differ
 * (`intake-docs-orders-pushed.test.ts`, 524.8 s, before `dependent-branches-merge-wave15.test.ts`).
 *
 * Paths are relative to the repository root, with `/`.
 */
export const LONG_FILES: Readonly<Record<string, number>> = {
  "packages/runtime/test/intake-docs-orders-added.test.ts": 1028,
  "packages/runtime/test/dependent-branches-merge.test.ts": 923,
  "packages/runtime/test/dependent-branches-merge-github.test.ts": 865,
  "packages/runtime/test/intake-docs-orders.test.ts": 765,
  "packages/runtime/test/intake-docs-no-conflict.test.ts": 534,
  "packages/runtime/test/dependent-branches-merge-wave15.test.ts": 522,
  "packages/runtime/test/intake-docs-own-head.test.ts": 476,
  "packages/capabilities/test/pr-executor.test.ts": 379,
  "packages/runtime/test/intake-docs-orders-pushed.test.ts": 254,
  "packages/runtime/test/merge-record.test.ts": 128,
  "packages/runtime/test/budget-pause.test.ts": 121,
  "packages/runtime/test/loop-merge.test.ts": 112,
  "packages/runtime/test/loop-research-budget.test.ts": 101,
};

/** A file's path relative to `root`, with `/` on every OS. */
export function repoPath(root: string, moduleId: string): string {
  return relative(root, moduleId).replaceAll("\\", "/");
}

/**
 * vitest's own order, with the files of `LONG_FILES` moved to the front of their project,
 * longest first.
 *
 * vitest starts a run's files in the order its sequencer gives, on as many workers as it has,
 * and a worker takes the next file when it is free. Without a results cache (CI never has one)
 * `BaseSequencer` orders a project's files by size in bytes, largest first, so a short file
 * whose cases run git for minutes starts last: in run 49380677015's first Windows shard
 * `intake-docs-orders.test.ts` (3685 bytes, 765 s) started 1196 s in, and for the shard's last
 * 17 minutes only it and `intake-docs-orders-added.test.ts` (started 997 s in) still ran.
 * Started first, the longest files overlap the many short ones.
 *
 * The shard cut is `BaseSequencer`'s (a hash of each path), so every unit file is still in
 * exactly one shard. Projects keep vitest's order among themselves, and every file not listed
 * keeps its place relative to the others.
 */
export class LongFilesFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const base = await super.sort(files);
    const root = this.ctx.config.root;
    const seconds = (spec: TestSpecification): number | undefined =>
      LONG_FILES[repoPath(root, spec.moduleId)];
    // BaseSequencer keeps each group of files (sequence.groupOrder, project, isolate) together.
    const groupOf = (spec: TestSpecification): string => {
      const c = spec.project.config;
      return `${c.sequence.groupOrder}\u0000${spec.project.name}\u0000${c.isolate}`;
    };
    const out: TestSpecification[] = [];
    let group: TestSpecification[] = [];
    const flush = () => {
      const long = group
        .filter((s) => seconds(s) !== undefined)
        .sort((a, b) => (seconds(b) ?? 0) - (seconds(a) ?? 0));
      out.push(...long, ...group.filter((s) => seconds(s) === undefined));
      group = [];
    };
    for (const spec of base) {
      const prev = group[0];
      if (prev && groupOf(prev) !== groupOf(spec)) flush();
      group.push(spec);
    }
    flush();
    return out;
  }
}
