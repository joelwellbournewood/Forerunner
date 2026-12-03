#!/usr/bin/env node
// Docs stay true: a change that touches a module must touch that module's maintainer doc,
// unless the PR body (or the commit messages in range) says "docs: none needed: <reason>".
// Usage: node scripts/docs-check.mjs [--base <ref>] [--body-file <path>] [--files <path>]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const MODULE_DOCS = [
  [/^packages\/platform\//, ["docs/maintainers/platform-notes.md"]],
  [/^packages\/state\//, ["docs/maintainers/data-model.md", "docs/maintainers/migrations.md"]],
  [/^packages\/vault\//, ["docs/maintainers/security.md"]],
  [/^packages\/billing\//, ["docs/maintainers/billing.md"]],
  [
    /^packages\/runtime\//,
    [
      "docs/maintainers/runtime.md",
      "docs/maintainers/sandbox.md",
      "docs/maintainers/extensions.md",
      "docs/maintainers/updates.md",
      "docs/maintainers/notifications.md",
      "docs/maintainers/model-watch.md",
      "docs/maintainers/data.md",
      "docs/maintainers/adding-a-provider.md",
      "docs/maintainers/adding-a-specialist.md",
    ],
  ],
  [/^packages\/commands\//, ["docs/maintainers/runtime.md", "docs/maintainers/commands.md"]],
  [/^packages\/memory\//, ["docs/maintainers/memory.md", "docs/maintainers/migrations.md"]],
  [/^packages\/critic\//, ["docs/maintainers/critic.md"]],
  [
    /^packages\/voice\//,
    ["docs/maintainers/adding-a-voice-provider.md", "docs/maintainers/voice.md"],
  ],
  [
    /^packages\/capabilities\//,
    [
      "docs/maintainers/adding-a-connector.md",
      "docs/maintainers/security.md",
      "docs/maintainers/capabilities.md",
      "docs/maintainers/email.md",
      "docs/maintainers/browser.md",
      "docs/maintainers/desktop-control.md",
      "docs/maintainers/cloudflare.md",
    ],
  ],
  [
    /^services\/state-api\//,
    ["docs/maintainers/architecture.md", "docs/maintainers/state-service.md"],
  ],
  [
    /^services\/cloud-runner\//,
    ["docs/maintainers/cloud-runner.md", "docs/maintainers/release.md"],
  ],
  [/^apps\//, ["docs/maintainers/apps.md", "docs/maintainers/platform-notes.md"]],
  [/^testenv\//, ["docs/maintainers/testing.md"]],
  [/^evals\//, ["docs/maintainers/testing.md", "docs/maintainers/adding-a-specialist.md"]],
  [/^tests\/e2e\//, ["docs/maintainers/testing.md"]],
  [/^\.github\/workflows\//, ["docs/maintainers/release.md", "docs/maintainers/testing.md"]],
  [
    /^scripts\//,
    [
      "docs/maintainers/testing.md",
      "docs/maintainers/release.md",
      "docs/maintainers/troubleshooting.md",
    ],
  ],
];
const WAIVER = /docs:\s*none needed\s*:\s*\S.*/i;

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function evaluate(changed, waiverText) {
  const waived = WAIVER.test(waiverText ?? "");
  const missing = [];
  const docsTouched = new Set(changed.filter((f) => f.startsWith("docs/")));
  for (const [re, docs] of MODULE_DOCS) {
    const moduleFiles = changed.filter((f) => re.test(f) && !/\.test\.ts$/.test(f));
    if (moduleFiles.length === 0) continue;
    if (!docs.some((d) => docsTouched.has(d))) {
      missing.push({
        module: re.source.replace(/\\\//g, "/").replace(/^\^|\/$/g, ""),
        docs,
        files: moduleFiles.slice(0, 5),
      });
    }
  }
  return { waived, missing, ok: waived || missing.length === 0 };
}

function changedFiles(base) {
  const out = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return out.split(/\r?\n/).filter(Boolean);
}

/** Whether `ref` names a commit in this checkout (git's own error stays out of the output). */
function hasRef(ref) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    return true;
  } catch {
    return false;
  }
}

function waiverText(base, bodyFile) {
  let text = "";
  if (bodyFile && existsSync(bodyFile)) text += readFileSync(bodyFile, "utf8");
  if (process.env.PR_BODY) text += `\n${process.env.PR_BODY}`;
  try {
    text += `\n${execFileSync("git", ["log", "--format=%B", `${base}..HEAD`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })}`;
  } catch {
    // no range available
  }
  return text;
}

/**
 * The branch this work started from, as a checkout may carry it, in the order the check tries
 * them when it is not named (w8i-redo-tests, W8i-fd-docscheck): the integration branch's
 * remote-tracking ref (a worktree has it), its local branch, then origin/main (a clone of main).
 */
export const BASE_CANDIDATES = [
  "origin/claude/nifty-knuth-f9udt0",
  "claude/nifty-knuth-f9udt0",
  "origin/main",
];

/**
 * The ref to diff from (`base...HEAD`: from the merge-base with it): the one named (--base or
 * DOCS_CHECK_BASE) when it is there, else the first of BASE_CANDIDATES there (`found`); else the
 * sentence that says why nothing can be checked.
 */
export function findBase(named, has = hasRef) {
  if (named)
    return has(named)
      ? { base: named, found: false }
      : {
          error: `docs-check: nothing was checked: ${named} is not a branch or commit in this checkout. Name the branch this work started from: pnpm docs:check --base <branch>.`,
        };
  const base = BASE_CANDIDATES.find((ref) => has(ref));
  return base
    ? { base, found: true }
    : {
        error: `docs-check: nothing was checked: none of ${BASE_CANDIDATES.slice(0, -1).join(", ")} or ${BASE_CANDIDATES.at(-1)} is in this checkout. Name the branch this work started from: pnpm docs:check --base <branch>, or set DOCS_CHECK_BASE.`,
      };
}

const isMain =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  const filesArg = arg("--files");
  // l4-selftasks-carried (L4-selftasks-125's rest): without the base the check printed git's own
  // error and passed. w8i-redo-tests (W8i-fd-docscheck): it then said "nothing was checked" and
  // still passed, so `pnpm check` was green in a worktree without the docs check. It finds the
  // branch this work started from itself now, and fails when it cannot.
  const found = findBase(arg("--base") || process.env.DOCS_CHECK_BASE || "");
  if (!filesArg && found.error) {
    console.error(found.error);
    process.exit(1);
  }
  const base = found.base ?? "HEAD";
  if (!filesArg && found.found)
    console.log(`docs-check: against ${base}, the branch this work started from.`);
  let changed;
  try {
    changed = filesArg
      ? readFileSync(filesArg, "utf8").split(/\r?\n/).filter(Boolean)
      : changedFiles(base);
  } catch (e) {
    console.error(`docs-check: nothing was checked: cannot diff against ${base} (${e.message}).`);
    process.exit(1);
  }
  const res = evaluate(changed, waiverText(base, arg("--body-file")));
  if (res.ok) {
    console.log(
      res.waived
        ? "docs-check: waived by 'docs: none needed: <reason>'."
        : `docs-check: ok (${changed.length} ${changed.length === 1 ? "file" : "files"}).`,
    );
    process.exit(0);
  }
  console.error("docs-check: modules changed without their maintainer doc:");
  for (const m of res.missing) {
    console.error(
      `  ${m.module}: touch one of ${m.docs.join(", ")} (changed: ${m.files.join(", ")})`,
    );
  }
  console.error("Add the doc change, or write 'docs: none needed: <reason>' in the PR body.");
  process.exit(1);
}
