import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";
import { BaseSequencer, type TestSpecification, type Vitest } from "vitest/node";
import { LONG_FILES, LongFilesFirst, repoPath } from "../src/long-files-first.ts";

const REPO = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");

/** The root config's unit project's include and exclude, as regular expressions. */
const UNIT_INCLUDE = [
  /^packages\/[^/]+\/test\/(.+\/)?[^/]+\.test\.ts$/,
  /^services\/[^/]+\/test\/(.+\/)?[^/]+\.test\.ts$/,
  /^testenv\/test\/(.+\/)?[^/]+\.test\.ts$/,
  /^evals\/test\/(.+\/)?[^/]+\.test\.ts$/,
  /^scripts\/(.+\/)?[^/]+\.test\.ts$/,
  /^apps\/mobile\/e2e\/(.+\/)?[^/]+\.test\.ts$/,
];
const UNIT_EXCLUDE = [/\.integration\.test\.ts$/, /(^|\/)node_modules\//, /(^|\/)dist\//];
const INTEGRATION_INCLUDE = [/^packages\/[^/]+\/test\/(.+\/)?[^/]+\.integration\.test\.ts$/];

/** Every .ts file under the include roots, relative to the repository, with `/`. */
function repoFiles(): string[] {
  const SKIP = new Set(["node_modules", ".git", "dist", "target", "gen", "coverage"]);
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(REPO, dir), { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const rel = join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (e.isFile() && e.name.endsWith(".ts")) out.push(toPosix(rel));
    }
  };
  for (const top of [
    "packages",
    "services",
    "testenv",
    "evals",
    "scripts",
    join("apps", "mobile", "e2e"),
  ])
    walk(top);
  return out.sort();
}
const FILES = repoFiles();
const UNIT = FILES.filter(
  (f) => UNIT_INCLUDE.some((re) => re.test(f)) && !UNIT_EXCLUDE.some((re) => re.test(f)),
);
const INTEGRATION = FILES.filter((f) => INTEGRATION_INCLUDE.some((re) => re.test(f)));

/** What a sequencer reads of vitest: the root, the shard, and each file's size (no results). */
function vitestOf(shard?: { index: number; count: number }): Vitest {
  return {
    config: { root: REPO, shard },
    cache: {
      getFileTestResults: () => undefined,
      getFileStats: (key: string) => ({
        size: statSync(join(REPO, key.slice(key.indexOf(":") + 1))).size,
      }),
    },
  } as unknown as Vitest;
}
function specsOf(project: string, files: string[]): TestSpecification[] {
  const config = { sequence: { groupOrder: 0 }, isolate: true };
  return files.map(
    (f) =>
      ({
        moduleId: join(REPO, f),
        project: { name: project, config },
      }) as unknown as TestSpecification,
  );
}
const pathOf = (s: TestSpecification) => repoPath(REPO, s.moduleId);
/** The matrix's shard number as ci.yml writes it. */
const SHARD = ["$", "{{ matrix.shard }}"].join("");
const CI_YML = () => readFileSync(join(REPO, ".github", "workflows", "ci.yml"), "utf8");
/** One job of ci.yml: its text from `  <id>:` to the next job. */
function ciJob(yml: string, id: string): string {
  const start = yml.indexOf(`\n  ${id}:\n`);
  expect(start, id).toBeGreaterThan(0);
  const rest = yml.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][a-z-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
/**
 * A `run: |` or `run: >` block's header: its indicators (chomping, indentation), then a comment
 * or nothing.
 */
const BLOCK_HEADER = /^[|>](?:[+-]?[1-9]?|[1-9][+-])(?:\s+#.*)?$/;
/** Each step's `run:` text in one job: the rest of its line, or the lines of a `run: |` block. */
function runTexts(job: string): string[] {
  const lines = job.split("\n");
  const out: string[] = [];
  lines.forEach((line, i) => {
    const m = /^( *)(?:- )?run: *(.*)$/.exec(line);
    if (!m) return;
    const indent = (m[1] ?? "").length;
    const head = m[2] ?? "";
    if (!BLOCK_HEADER.test(head)) {
      out.push(head);
      return;
    }
    const block: string[] = [];
    for (const next of lines.slice(i + 1)) {
      if (next.trim() !== "" && next.length - next.trimStart().length <= indent) break;
      block.push(next.trim());
    }
    out.push(block.join("\n"));
  });
  return out;
}
/**
 * A command that runs the unit tests: `pnpm test:unit` or `pnpm run test:unit`, with any of pnpm's
 * own options before the script (`-w`, `--filter <name>`, `-C <dir>`), or the vitest command it
 * stands for.
 */
const UNIT_RUN =
  /\bpnpm(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+(?:run\s+)?test:unit(?![\w:-])|\bvitest run\b.*--project[ =]unit(?![\w-])/;
/** The ids of ci.yml's jobs with a step whose run text, anywhere in it, runs the unit tests. */
function unitTestJobs(yml: string): string[] {
  const jobs = yml.slice(yml.indexOf("\njobs:\n"));
  return [...jobs.matchAll(/\n {2}([a-z][a-z-]*):\n/g)]
    .map((m) => m[1] ?? "")
    .filter((id) => runTexts(ciJob(jobs, id)).some((run) => UNIT_RUN.test(run)));
}
const LONGEST_FIRST = Object.entries(LONG_FILES)
  .sort((a, b) => b[1] - a[1])
  .map(([f]) => f);

describe('the unit files that take longest start first (testing.md, "The CI jobs and why they are split")', () => {
  it("the root config's unit project includes what this test walks, and its sequencer is LongFilesFirst", async () => {
    const root = (await import("../../vitest.config.ts")).default as {
      test: {
        sequence: { sequencer: unknown };
        projects: { test: { name: string; include: string[]; exclude: string[] } }[];
      };
    };
    expect(root.test.sequence.sequencer).toBe(LongFilesFirst);
    const unit = root.test.projects.find((p) => p.test.name === "unit")?.test;
    expect(unit?.include).toEqual([
      "packages/*/test/**/*.test.ts",
      "services/*/test/**/*.test.ts",
      "testenv/test/**/*.test.ts",
      "evals/test/**/*.test.ts",
      "scripts/**/*.test.ts",
      "apps/mobile/e2e/**/*.test.ts",
    ]);
    expect(unit?.exclude).toEqual(["**/*.integration.test.ts", "**/node_modules/**", "**/dist/**"]);
    expect(UNIT.length).toBeGreaterThan(600);
  });

  it("every listed file is a unit file of the repository, and the list is in seconds measured on CI", () => {
    for (const [f, seconds] of Object.entries(LONG_FILES)) {
      expect(UNIT, f).toContain(f);
      expect(seconds, f).toBeGreaterThanOrEqual(100);
    }
  });

  it("vitest's own order starts a short file that runs for minutes after hundreds of larger ones; LongFilesFirst starts the listed files first, longest first, and keeps vitest's order for the rest", async () => {
    const specs = specsOf("unit", UNIT);
    const base = (await new BaseSequencer(vitestOf()).sort(specs)).map(pathOf);
    expect(base.indexOf("packages/runtime/test/intake-docs-orders.test.ts")).toBeGreaterThan(300);

    const ours = (await new LongFilesFirst(vitestOf()).sort(specs)).map(pathOf);
    expect(ours.slice(0, LONGEST_FIRST.length)).toEqual(LONGEST_FIRST);
    expect(ours.slice(LONGEST_FIRST.length)).toEqual(base.filter((f) => !(f in LONG_FILES)));
    expect([...ours].sort()).toEqual([...UNIT].sort());
  });

  it("another project keeps its place and its order; the listed files move only inside the unit project", async () => {
    expect(INTEGRATION.length).toBeGreaterThan(0);
    const specs = [...specsOf("unit", UNIT), ...specsOf("integration", INTEGRATION)];
    const base = await new BaseSequencer(vitestOf()).sort(specs);
    const ours = await new LongFilesFirst(vitestOf()).sort(specs);
    const projects = (list: TestSpecification[]) => list.map((s) => s.project.name);
    expect(projects(ours)).toEqual(projects(base));
    const of = (list: TestSpecification[], name: string) =>
      list.filter((s) => s.project.name === name).map(pathOf);
    expect(of(ours, "integration")).toEqual(of(base, "integration"));
    expect(of(ours, "unit").slice(0, LONGEST_FIRST.length)).toEqual(LONGEST_FIRST);
  });

  it("ci.yml's Windows unit jobs run shards 1 to N of N, and those N shards hold every unit file once", async () => {
    const job = ciJob(CI_YML(), "unit-windows");
    const count = Number(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)\n/.exec(job)?.[1]);
    expect(count).toBeGreaterThanOrEqual(3);
    expect(job).toContain(`name: unit tests ${SHARD} of ${count} (windows-latest)\n`);
    expect(job).toContain(`run: pnpm test:unit --shard=${SHARD}/${count}\n`);
    expect(job).toContain(
      `        shard: [${Array.from({ length: count }, (_, i) => i + 1).join(", ")}]\n`,
    );
    expect(job).toContain(`name: test-logs-windows-unit-${SHARD}\n`);

    const specs = specsOf("unit", UNIT);
    const seen: string[] = [];
    for (let index = 1; index <= count; index += 1) {
      const shard = (await new LongFilesFirst(vitestOf({ index, count })).shard(specs)).map(pathOf);
      expect(shard.length, `shard ${index}`).toBeGreaterThanOrEqual(
        Math.floor(UNIT.length / count),
      );
      expect(shard.length, `shard ${index}`).toBeLessThanOrEqual(Math.ceil(UNIT.length / count));
      seen.push(...shard);
    }
    expect(seen.sort()).toEqual([...UNIT].sort());
  });

  it("ci.yml's Linux unit job runs every unit file in one run, and check (ubuntu-latest), which keeps its name, no longer runs them", () => {
    const yml = CI_YML();
    const job = ciJob(yml, "unit-linux");
    expect(job).toContain("    name: unit tests (ubuntu-latest)\n");
    expect(job).toContain("    runs-on: ubuntu-latest\n");
    expect(job).toContain("        run: pnpm test:unit\n");
    expect(job).toContain("        run: pnpm secrets:scan --logs\n");
    expect(job).toContain("          name: test-logs-ubuntu-unit\n");
    expect(ciJob(yml, "check-linux")).toContain("    name: check (ubuntu-latest)\n");
    // The jobs with a step that runs the unit tests: the Linux one (every file, above) and the
    // Windows shards (every file once across them, above). No job runs them twice on one system.
    expect(unitTestJobs(yml)).toEqual(["unit-linux", "unit-windows"]);
    // A step is found however its run text holds the command: in a `run: |` block (its header with
    // a comment too), after &&, with pnpm's own options before the script, or as the vitest
    // command `pnpm test:unit` stands for.
    const typecheck = "        run: pnpm typecheck\n";
    const checkLinux = ciJob(yml, "check-linux");
    expect(checkLinux).toContain(typecheck);
    for (const run of [
      "        run: |\n          pnpm typecheck\n          pnpm test:unit\n",
      "        run: | # the unit tests\n          pnpm typecheck\n          pnpm test:unit\n",
      "        run: pnpm typecheck && pnpm test:unit\n",
      "        run: pnpm typecheck && pnpm -w test:unit\n",
      "        run: pnpm typecheck && pnpm exec vitest run --project unit\n",
    ]) {
      const mutated = yml.replace(checkLinux, () => checkLinux.replace(typecheck, run));
      expect
        .soft(unitTestJobs(mutated), run)
        .toEqual(["check-linux", "unit-linux", "unit-windows"]);
    }
  });

  it("a path is relative to the root, with / on every OS", () => {
    expect(repoPath(REPO, join(REPO, "packages", "runtime", "test", "x.test.ts"))).toBe(
      "packages/runtime/test/x.test.ts",
    );
  });
});
