import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "@forerunner/platform";
import { describe, expect, it } from "vitest";

const REPO = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/** One job of `.github/workflows/desktop.yml`: its text from `  <name>:` to the next job. */
function jobOf(yml: string, name: string): string {
  const start = yml.indexOf(`\n  ${name}:\n`);
  if (start < 0) return "";
  const rest = yml.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][a-z-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The step names of a job, in order. */
const stepNames = (job: string) => [...job.matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1]);

/**
 * w8i-redo-tests, wave 8 (W8i-win-jobtime): the Desktop app workflow is the release gate (its
 * build is what the owner installs). On b23f0e1 (run 47073542696) its windows-latest build job
 * was cancelled at its 60 minutes during the installed app check with nothing failed: the UI unit
 * tests took 37.5 of them on a slow runner (22 at f8e8bb6) and the installed check over 13 (7).
 * The UI and approvals-web unit tests now run in their own job beside the build, on both
 * systems, so the build job's 60 minutes are left to the build and its checks, and a hang in
 * either job still ends it. Every step is kept.
 */
describe("w8i-redo-tests, wave 8: the Desktop app workflow's unit tests run beside the build (W8i-win-jobtime)", () => {
  const yml = readFileSync(join(REPO, ".github", "workflows", "desktop.yml"), "utf8");
  const build = jobOf(yml, "build");
  const unit = jobOf(yml, "ui-unit");

  it("the build job runs no unit test suite and keeps every other step, within 60 minutes", () => {
    expect(build).toContain("timeout-minutes: 60");
    expect(stepNames(build)).toEqual([
      "Linux system packages",
      "Playwright browser (Chromium) for the UI tests",
      "Playwright UI tests",
      "Rust format (desktop shell)",
      "Rust lint (desktop shell)",
      "Rust unit tests (desktop shell)",
      "Tauri build (unsigned unless secrets are present)",
      "Bundled runtime starts on its own (scripts/runtime-payload-smoke.mjs)",
      "Installed app check (scripts/installed-check.*)",
    ]);
    expect(build).not.toContain("pnpm --filter @forerunner/ui test\n");
    expect(build).not.toContain("pnpm --filter @forerunner/approvals-web test");
  });

  it("job ui-unit runs the UI and approvals-web unit tests on ubuntu-22.04 and windows-latest, within 60 minutes, with no needs", () => {
    expect(unit, "no job ui-unit in desktop.yml").not.toBe("");
    expect(unit).toContain("os: [ubuntu-22.04, windows-latest]");
    expect(unit).toContain(["runs-on: $", "{{ matrix.os }}"].join(""));
    expect(unit).toContain("fail-fast: false");
    expect(unit).toContain("timeout-minutes: 60");
    expect(unit).not.toContain("needs:");
    expect(stepNames(unit)).toEqual([
      "UI unit tests",
      "Approvals web unit tests (jsdom, fake state service on 127.0.0.1)",
    ]);
    expect(unit).toContain("run: pnpm install --frozen-lockfile");
    expect(unit).toContain("run: pnpm --filter @forerunner/ui test\n");
    expect(unit).toContain("run: pnpm --filter @forerunner/approvals-web test");
  });
});
