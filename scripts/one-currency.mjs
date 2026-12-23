#!/usr/bin/env node
// Lint for a second currency (ADR 0128): Forerunner counts in US dollars, for everything. A franc
// figure, an exchange rate or a word for either in the sources is how two amounts for one limit came
// to disagree, so the sources may not name one outside the files listed here, each with its reason.
//
// Usage: node scripts/one-currency.mjs [paths...]   (default: the sources of packages, services and
// apps, and the instructions the models read in evals/registry)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The files that must know the word, and why. */
export const ALLOWED = {
  "packages/state/src/francs.ts": "reads and clears what an earlier version kept in francs",
  "packages/state/src/index.ts": "exports that file",
  "packages/state/src/repos/base.ts": "a write of a limit clears it",
  "packages/state/src/schema.ts": "the unread franc columns, kept for an older Forerunner",
  "packages/runtime/src/setup/francs-to-dollars.ts": "the one-time conversion",
  "packages/runtime/src/setup/francs-in-records.ts":
    "the same, for what can still be undone or answered",
  "packages/runtime/src/daemon/compose.ts": "runs the conversion",
  "packages/runtime/src/daemon/dollars-notice.ts": "the conversion's notice",
  "packages/runtime/src/daemon/request-words.ts": "the conversion's notice, in words",
  "packages/runtime/src/daemon/settings-route.ts": "refuses an old franc key",
  "packages/billing/src/cents.ts": "refuses an amount typed in another currency",
  "packages/commands/src/registry.ts": "refuses an amount an older page sends in francs",
  "packages/commands/src/intent.ts": "refuses an amount typed in another currency",
  "apps/ui/src/mobile/intent.ts": "refuses an amount typed in another currency",
  "packages/capabilities/src/email/policy.ts": "finds commitments in mail other people write",
  "packages/runtime/src/loop/status-board-words.ts": "takes amounts of any currency out of a post",
  "packages/runtime/src/session/task-list-notes.ts": "finds an amount of any currency in a note",
};

const WORDS =
  /\bCHF\b|(?:^|[^a-z])chf(?=[^a-z]|$)|\bfrancs?\b|\bcentimes?\b|\bexchange rate\b|\bday's rate\b/i;
const CAMEL_CASE = /[a-z]Chf(?=[A-Z]|\b)|\bchf[A-Z]/;
/** Names of old log entries ("W8j-chf-task", "rule continue-budget-chf-roundtrip") say nothing of money. */
const ENTRY_NAME = /\b[A-Za-z]\w*(?:-[A-Za-z0-9]+)+\b/g;

/** The lines of a file that name a second currency: `[line number, text]`. */
export function secondCurrencyLines(text) {
  return text
    .split("\n")
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => [WORDS, CAMEL_CASE].some((re) => re.test(line.replace(ENTRY_NAME, ""))));
}

const SOURCES =
  /^(?:(?:packages|services|apps)\/[^/]+\/src\/.*\.(?:ts|tsx|css|html)|evals\/registry\/(?:principals|specialists|critic|helper)\/.*\.md)$/;
const MIGRATIONS = "packages/state/src/migrations/";

function main(args) {
  const files = args.length
    ? args
    : execFileSync(
        "git",
        ["ls-files", "-co", "--exclude-standard", "packages", "services", "apps", "evals/registry"],
        {
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        },
      )
        .split("\n")
        .filter((f) => SOURCES.test(f) && !f.startsWith(MIGRATIONS) && !(f in ALLOWED));
  let found = 0;
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue; // deleted in the working tree
    }
    for (const [n, line] of secondCurrencyLines(text)) {
      found++;
      console.error(`${file}:${n}: ${line.trim().slice(0, 160)}`);
    }
  }
  if (found > 0) {
    console.error(
      `one-currency: ${found} line(s) name a second currency; Forerunner counts in US dollars (ADR 0128)`,
    );
    process.exit(1);
  }
  console.log(`one-currency: ${files.length} files count in US dollars`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
