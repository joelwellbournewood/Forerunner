import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module
import { evaluate } from "./docs-check.mjs";

describe("docs-check", () => {
  it("passes when the module doc is touched", () => {
    const r = evaluate(["packages/runtime/src/hooks.ts", "docs/maintainers/runtime.md"], "");
    expect(r.ok).toBe(true);
  });
  it("fails when a module changes without its doc", () => {
    const r = evaluate(["packages/billing/src/router.ts"], "");
    expect(r.ok).toBe(false);
    expect(r.missing[0].docs).toContain("docs/maintainers/billing.md");
  });
  it("ignores test-only changes", () => {
    expect(evaluate(["packages/billing/test/router.test.ts"], "").ok).toBe(true);
  });
  it("accepts an explicit waiver with a reason", () => {
    expect(evaluate(["packages/billing/src/router.ts"], "docs: none needed: comment typo").ok).toBe(
      true,
    );
    expect(evaluate(["packages/billing/src/router.ts"], "docs: none needed").ok).toBe(false);
  });

  it("is not waived by the pull request template left as it is", () => {
    const template = readFileSync(
      join(process.cwd(), ".github", "pull_request_template.md"),
      "utf8",
    );
    expect(evaluate(["packages/billing/src/router.ts"], template).ok).toBe(false);
  });

  // l4-selftasks-carried (L4-selftasks-125's rest, L4f-left-7): in a worktree or a clone without
  // origin/main the check printed git's "fatal: ambiguous argument" and a multi-line error, then
  // "nothing to check", and passed. It says now that nothing was checked and what it needs.
  it("says what it needs when origin/main is not there, and checks with --base", () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-docs-check-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" });
    git("init", "-q", "-b", "work");
    git(
      "-c",
      "user.email=t@example.invalid",
      "-c",
      "user.name=t",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "start",
    );
    git("branch", "start");
    writeFileSync(join(dir, "x.md"), "x\n");
    git("add", "x.md");
    git("-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-q", "-m", "x");
    const script = join(process.cwd(), "scripts", "docs-check.mjs");
    const { DOCS_CHECK_BASE: _unset, ...env } = process.env;
    const bare = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env });
    // w8i-redo-tests (W8i-fd-docscheck): with no branch to check against it now fails (exit 1,
    // on stderr) instead of passing with "nothing was checked"; it still says what it needs.
    expect(bare.status).toBe(1);
    expect(bare.stdout).toBe("");
    expect(bare.stderr.trim()).toBe(
      "docs-check: nothing was checked: none of origin/claude/nifty-knuth-f9udt0, claude/nifty-knuth-f9udt0 or origin/main is in this checkout. Name the branch this work started from: pnpm docs:check --base <branch>, or set DOCS_CHECK_BASE.",
    );
    const based = spawnSync(process.execPath, [script, "--base", "start"], {
      cwd: dir,
      encoding: "utf8",
      env,
    });
    expect(based.status).toBe(0);
    expect(based.stdout.trim()).toBe("docs-check: ok (1 file).");
  });
});

/**
 * w8i-redo-tests, wave 8 (W8i-fd-docscheck; area 4's fix and review): in a worktree `pnpm
 * docs:check` printed "nothing was checked" and passed unless given --base, so `pnpm check` was
 * green there without the docs check. It now finds the branch this work started from itself (the
 * integration branch's remote-tracking ref, else its local branch, else origin/main; or --base,
 * or DOCS_CHECK_BASE) and diffs from the merge-base with it; with none in the checkout it fails.
 */
describe("w8i-redo-tests, wave 8: the docs check finds the branch this work started from (W8i-fd-docscheck)", () => {
  const script = join(process.cwd(), "scripts", "docs-check.mjs");
  const { DOCS_CHECK_BASE: _unset, PR_BODY: _body, ...env } = process.env;
  const who = ["-c", "user.email=t@example.invalid", "-c", "user.name=t"];
  /** A checkout whose work branch changed packages/billing without its doc. */
  function checkout(base: "origin" | "local" | "none") {
    const dir = mkdtempSync(join(tmpdir(), "fr-docs-check-base-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" });
    git("init", "-q", "-b", "work");
    git(...who, "commit", "-q", "--allow-empty", "-m", "start");
    if (base === "origin")
      git("update-ref", "refs/remotes/origin/claude/nifty-knuth-f9udt0", "HEAD");
    if (base === "local") git("branch", "claude/nifty-knuth-f9udt0");
    mkdirSync(join(dir, "packages", "billing", "src"), { recursive: true });
    writeFileSync(join(dir, "packages", "billing", "src", "router.ts"), "export {};\n");
    git("add", ".");
    git(...who, "commit", "-q", "-m", "router");
    const check = () => spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env });
    const addDoc = () => {
      mkdirSync(join(dir, "docs", "maintainers"), { recursive: true });
      writeFileSync(join(dir, "docs", "maintainers", "billing.md"), "# billing\n");
      git("add", ".");
      git(...who, "commit", "-q", "-m", "doc");
    };
    return { dir, check, addDoc };
  }

  it("a worktree with origin/claude/nifty-knuth-f9udt0: a module changed without its doc fails with no --base; with the doc it passes", () => {
    const c = checkout("origin");
    const bad = c.check();
    expect(bad.status).toBe(1);
    expect(bad.stdout.trim()).toBe(
      "docs-check: against origin/claude/nifty-knuth-f9udt0, the branch this work started from.",
    );
    expect(bad.stderr).toContain(
      "packages/billing: touch one of docs/maintainers/billing.md (changed: packages/billing/src/router.ts)",
    );
    c.addDoc();
    const good = c.check();
    expect(good.status).toBe(0);
    expect(good.stdout.trim().split("\n")).toEqual([
      "docs-check: against origin/claude/nifty-knuth-f9udt0, the branch this work started from.",
      "docs-check: ok (2 files).",
    ]);
    rmSync(c.dir, { recursive: true, force: true });
  });

  it("only the local branch claude/nifty-knuth-f9udt0: the check runs against it", () => {
    const c = checkout("local");
    const bad = c.check();
    expect(bad.status).toBe(1);
    expect(bad.stdout.trim()).toBe(
      "docs-check: against claude/nifty-knuth-f9udt0, the branch this work started from.",
    );
    expect(bad.stderr).toContain("packages/billing: touch one of docs/maintainers/billing.md");
    rmSync(c.dir, { recursive: true, force: true });
  });

  it("no branch to check against and no --base: it fails and says what it needs; a --base that is not there fails too", () => {
    const c = checkout("none");
    const none = c.check();
    expect(none.status).toBe(1);
    expect(none.stdout).toBe("");
    expect(none.stderr.trim()).toBe(
      "docs-check: nothing was checked: none of origin/claude/nifty-knuth-f9udt0, claude/nifty-knuth-f9udt0 or origin/main is in this checkout. Name the branch this work started from: pnpm docs:check --base <branch>, or set DOCS_CHECK_BASE.",
    );
    const missing = spawnSync(process.execPath, [script, "--base", "gone"], {
      cwd: c.dir,
      encoding: "utf8",
      env,
    });
    expect(missing.status).toBe(1);
    expect(missing.stderr.trim()).toBe(
      "docs-check: nothing was checked: gone is not a branch or commit in this checkout. Name the branch this work started from: pnpm docs:check --base <branch>.",
    );
    rmSync(c.dir, { recursive: true, force: true });
  });
});
