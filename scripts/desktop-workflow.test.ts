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

/** A job's `needs:` as a sorted list (`needs: build` or `needs: [a, b]`). */
function needsOf(job: string): string[] {
  const m = job.match(/^ {4}needs: (.+)$/m);
  const list = m?.[1];
  if (!list) return [];
  return list
    .replace(/[[\]]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

/**
 * w8j-carried-rest, wave 8 (W8i-rv8-redinstallers, never cut: a false sentence about what the
 * owner installs). Since W8i-win-jobtime the UI and approvals-web unit tests run in job ui-unit
 * beside the build, and the build job uploaded `desktop-<os>` itself, so a run whose UI unit tests
 * failed (or whose window check failed) still carried installers, while docs/setup-guide.md says
 * "A red run has no installers". The build now leaves its installers under an unchecked name
 * (`build-<os>`, which the window check installs); only a last job that needs every test job
 * hands them over as `desktop-<os>`, and a red or cancelled run deletes the unchecked ones.
 */
describe("w8j-carried-rest, wave 8: a red Desktop app run has no installers (W8i-rv8-redinstallers)", () => {
  const yml = readFileSync(join(REPO, ".github", "workflows", "desktop.yml"), "utf8");
  const build = jobOf(yml, "build");
  const windowJob = jobOf(yml, "window");
  const installers = jobOf(yml, "installers");
  const drop = jobOf(yml, "drop-unchecked");

  it("the build job uploads its installers only under the unchecked name build-<os>", () => {
    expect(build).toContain(["name: build-$", "{{ matrix.os }}"].join(""));
    expect(build).not.toMatch(/name: desktop-/);
    // Every installer kind is still uploaded (and only those).
    for (const glob of ["msi/*.msi", "nsis/*.exe", "appimage/*.AppImage", "deb/*.deb"]) {
      expect(build).toContain(`apps/desktop/src-tauri/target/release/bundle/${glob}`);
    }
  });

  it("the window check installs the unchecked Windows build", () => {
    expect(needsOf(windowJob)).toEqual(["build"]);
    expect(windowJob).toContain("name: build-windows-latest");
  });

  // sk-carried-nc (W8j-rvcr-testingdoc): testing.md's steps of the window job name the artifact
  // the job downloads; before, they named `desktop-windows-latest`, which exists only after it.
  it("testing.md says the window check downloads build-windows-latest, the artifact it reads", () => {
    const testing = readFileSync(join(REPO, "docs", "maintainers", "testing.md"), "utf8");
    const step = testing.match(/1\. downloads the MSI the build job uploaded \(`([^`]+)`/);
    expect(step?.[1]).toBe("build-windows-latest");
  });

  it("job installers needs build, ui-unit and window, runs only when all passed, and hands over desktop-<os>", () => {
    expect(installers, "no job installers in desktop.yml").not.toBe("");
    expect(needsOf(installers)).toEqual(["build", "ui-unit", "window"]);
    // No `if:` of its own: a job with needs runs only when every one of them succeeded.
    expect(installers).not.toMatch(/^ {4}if:/m);
    for (const os of ["ubuntu-22.04", "windows-latest"]) {
      expect(installers).toContain(`name: desktop-${os}\n`);
      expect(installers).toContain(`pattern: build-${os}\n`);
    }
    expect(installers.match(/uses: actions\/upload-artifact\/merge@v4/g)?.length).toBe(2);
    expect(installers.match(/delete-merged: true/g)?.length).toBe(2);
  });

  it("job drop-unchecked deletes the unchecked builds of a run that is red or cancelled", () => {
    expect(drop, "no job drop-unchecked in desktop.yml").not.toBe("");
    expect(needsOf(drop)).toEqual(["build", "ui-unit", "window"]);
    const cond = drop.match(/^ {4}if: (.+)$/m)?.[1] ?? "";
    expect(cond).toContain("always()");
    for (const job of ["build", "ui-unit", "window"]) {
      expect(cond).toContain(`needs.${job}.result != 'success'`);
    }
    expect(drop).toContain("actions: write");
    expect(drop).toContain('startswith("build-")');
    expect(drop).toContain("-X DELETE");
  });

  it("no other job uploads an artifact named desktop-<os>", () => {
    const uploads = [...yml.matchAll(/^ {10}name: (desktop-[^\n]+)$/gm)].map((m) => m[1]);
    // Only the installers job's two merges and the window check's screenshots.
    expect(uploads.sort()).toEqual([
      "desktop-ubuntu-22.04",
      "desktop-window-check",
      "desktop-windows-latest",
    ]);
  });

  it("the setup guide says what a red run means and names the artifacts the run has", () => {
    const guide = readFileSync(join(REPO, "docs", "setup-guide.md"), "utf8");
    expect(guide).toContain("A red run has no installers");
    expect(guide).toContain("`desktop-windows-latest`");
    expect(guide).toContain("`desktop-ubuntu-22.04`");
    expect(guide).not.toContain("`desktop-ubuntu-latest`");
  });
});

/**
 * sk-carried-nc, SK (W8j-rvcr-macosstep, never cut: a false step in a check the owner walks).
 * The redinstallers U-entry's "Check in the app" step told the owner to look for
 * `desktop-macos-latest`, but the Desktop app matrix builds only ubuntu-22.04 and windows-latest,
 * so a green run has two installer artifacts. Every artifact name a page the owner reads before a
 * release says (the setup guide, release.md, the update log, the requirements and the user guide)
 * is one the workflow makes.
 */
describe("sk-carried-nc, SK: the owner's pages name only the installer artifacts the run makes (W8j-rvcr-macosstep)", () => {
  const yml = readFileSync(join(REPO, ".github", "workflows", "desktop.yml"), "utf8");
  const made = new Set([...yml.matchAll(/^ {10}name: (desktop-[^\n]+)$/gm)].map((m) => m[1] ?? ""));
  const matrix = (jobOf(yml, "build").match(/os: \[([^\]]+)\]/)?.[1] ?? "")
    .split(",")
    .map((s) => s.trim());

  it("the matrix is ubuntu-22.04 and windows-latest, and each has its desktop-<os> artifact", () => {
    expect(matrix).toEqual(["ubuntu-22.04", "windows-latest"]);
    for (const os of matrix) expect(made.has(`desktop-${os}`)).toBe(true);
    expect([...made].some((n) => n.includes("macos"))).toBe(false);
  });

  /** The `desktop-<os>` names a text gives that the run does not make. */
  const unmade = (text: string) =>
    [...text.matchAll(/desktop-(?:ubuntu|windows|macos)[\w.-]*/g)]
      .map((m) => m[0].replace(/[.-]+$/, ""))
      .filter((name) => !made.has(name));

  it("the check finds the false step: desktop-macos-latest is no artifact of the run", () => {
    // The redinstallers U-entry's step as the review read it.
    const step =
      "A green run lists three desktop-* artifacts (desktop-ubuntu-22.04, desktop-windows-latest, desktop-macos-latest).";
    expect(unmade(step)).toEqual(["desktop-macos-latest"]);
    // The step as it should read: the two artifacts the run makes.
    expect(
      unmade(
        "A green run lists two desktop-* artifacts (desktop-ubuntu-22.04, desktop-windows-latest).",
      ),
    ).toEqual([]);
  });

  it("every desktop-<os> the owner's pages name is an artifact the run makes", () => {
    const pages = [
      join("docs", "setup-guide.md"),
      join("docs", "user-guide.md"),
      join("docs", "requirements.md"),
      join("docs", "maintainers", "release.md"),
      join("docs", "status", "UPDATE-LOG.md"),
    ];
    const named = pages.flatMap((page) =>
      [
        ...readFileSync(join(REPO, page), "utf8").matchAll(
          /desktop-(?:ubuntu|windows|macos)[\w.-]*/g,
        ),
      ]
        .map((m) => m[0].replace(/[.-]+$/, ""))
        .map((name) => ({ page, name })),
    );
    expect(named.filter(({ name }) => !made.has(name))).toEqual([]);
    // The setup guide's download step names both.
    expect(named.filter((n) => n.page.endsWith("setup-guide.md")).map((n) => n.name)).toEqual([
      "desktop-windows-latest",
      "desktop-ubuntu-22.04",
    ]);
  });
});
