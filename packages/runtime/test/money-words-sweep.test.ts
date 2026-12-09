import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";

/**
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0008 amendment of
 * 2026-12-09, point 1). Since the floor, an amount of 5,000 to 9,999 micro-CHF formats as "CHF
 * 0.00" (half-up said CHF 0.01), so a figure printed without `moneyWords` (or `aboutWords`,
 * `chfWords`, `chfMicroWords`, `chfWordsAt`) says money that was spent as none. The review of
 * fix-up 1 found the critic's session review doing it; the sweep found the same in the session
 * log's review, start and joined lines, the drawer's run line, the switch lines, a plan's approval
 * steps, the chat's facts, the calibration notice, the model watch, the summary's correction and
 * the email's Cost. This guard counts, per source file, the CHF formatter calls with none of those
 * words on their line or the two before it, and holds each file to the calls this sweep read and
 * kept, each for the reason given: a new bare call, or a fixed site put back, fails here. The
 * behaviour at each fixed site is tested in under-a-centime-a01.test.ts, session-review-inbox,
 * the critic's session-review-a01-fixup2 and the email command tests.
 */
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCES = [
  "packages/runtime/src",
  "packages/critic/src",
  "packages/capabilities/src",
  "packages/commands/src",
  "apps/ui/src",
  "apps/approvals-web/src",
];
const CALL = /\b(?:formatChf|chfText|formatChfMicro|chfOf)\(/g;
const WORDS = /\b(?:moneyWords|aboutWords|moneyWordsFirst|chfWords|chfMicroWords|chfWordsAt)\(/;
const DEFINITION =
  /^\s*(?:export )?(?:function|const) (?:formatChf|chfText|formatChfMicro|chfOf)\b/;

/** The calls each file keeps, and why each says no amount above zero as CHF 0.00. */
const KEPT: Record<string, { calls: number; why: string }> = {
  "packages/runtime/src/conversation/agent.ts": {
    calls: 1,
    why: "a chat turn's budget, a configured figure of whole centimes",
  },
  "packages/runtime/src/daemon/event-lines.ts": {
    calls: 8,
    why: "the lines' `chf` helpers (each use wrapped), the helper lines' formatter (capWords and helperEntry wrap it), the session's budget the person set, and a ChfAmount pair the oversize words wrap",
  },
  "packages/runtime/src/daemon/oversize-view.ts": {
    calls: 2,
    why: "ChfAmount pairs: `about` and `plain` in oversize-words say them with moneyWords",
  },
  "packages/runtime/src/daemon/plan-tasks.ts": {
    calls: 2,
    why: "ChfAmount pairs for the oversize and review-may-wait words, which wrap them",
  },
  "packages/runtime/src/daemon/server.ts": {
    calls: 2,
    why: "a task budget's ChfAmount pair, and what is left of a budget, already cut to whole centimes (leftMoney)",
  },
  "packages/runtime/src/daemon/start-gate.ts": {
    calls: 3,
    why: "the start's budget the person set and the month's cap, whole centimes",
  },
  "packages/runtime/src/daemon/task-display.ts": {
    calls: 1,
    why: "the helpers' formatter, wrapped by helperEntry",
  },
  "packages/runtime/src/daemon/views.ts": {
    calls: 4,
    why: "costQuoteOf's match key (never shown), lineOf's `chf` helper (each use wrapped), and what is left of a budget, already cut to whole centimes",
  },
  "packages/runtime/src/loop/commands.ts": {
    calls: 3,
    why: "a parser of typed CHF named chfOf, not a formatter",
  },
  "packages/runtime/src/models/watch.ts": {
    calls: 1,
    why: "the eval budget, a configured ceiling",
  },
  "packages/runtime/src/money-words.ts": {
    calls: 1,
    why: "chfText itself, which chfMicroWords and chfWordsAt wrap",
  },
  "packages/runtime/src/notifications/producers.ts": {
    calls: 2,
    why: "a cap the person typed, whole centimes",
  },
  "packages/runtime/src/registry/approval.ts": {
    calls: 2,
    why: "an eval set's ceiling and budget, configured figures",
  },
  "packages/runtime/src/session/budget-card.ts": {
    calls: 4,
    why: "the card's local chfText, which wraps moneyWords",
  },
  "packages/runtime/src/session/executor.ts": {
    calls: 12,
    why: "the executor's private chfText, which wraps moneyWords",
  },
  "packages/runtime/src/session/intake.ts": {
    calls: 1,
    why: "an audit note's figure, not a sentence the person reads",
  },
  "packages/runtime/src/session/result.ts": {
    calls: 3,
    why: "ChfAmount pairs the oversize words wrap",
  },
  "packages/runtime/src/session/start-missed.ts": {
    calls: 3,
    why: "what is left of the month's cap, cut to whole centimes, and the formatter the caller gives (chfWordsAt)",
  },
  "packages/runtime/src/setup/plan-allowance.ts": {
    calls: 1,
    why: "an allowance the person typed",
  },
  "packages/critic/src/session-review.ts": {
    calls: 12,
    why: "the review's chfText, which wraps moneyWords (session-review-a01-fixup2.test.ts)",
  },
  "packages/capabilities/src/email/commands.ts": {
    calls: 2,
    why: "the per-email cap the person set",
  },
  "packages/capabilities/src/email/money.ts": {
    calls: 1,
    why: "formatUsdMicroAsChf itself, kept for the cap's USD; costs and estimates use usdMicroAsChfWords",
  },
  "packages/commands/src/commands/settings.ts": {
    calls: 1,
    why: "a session cap the person typed",
  },
  "apps/ui/src/lib/intake-card.ts": {
    calls: 3,
    why: "a reader of a task's CHF named chfOf, not a formatter",
  },
  "apps/ui/src/mobile/change-card.ts": {
    calls: 1,
    why: "a budget on a change card, typed in whole centimes",
  },
  "apps/ui/src/pages/SessionPage.tsx": {
    calls: 2,
    why: "a line's part in whole centimes above zero; under a centime the page says less than CHF 0.01",
  },
  "apps/ui/src/pages/SettingsFields.tsx": {
    calls: 1,
    why: "the run budget's fixed most",
  },
  "apps/ui/src/pages/SetupPage.tsx": {
    calls: 2,
    why: "the caps the person types at setup",
  },
  "apps/ui/src/pages/UpdatesPage.tsx": {
    calls: 1,
    why: "the eval budget, a configured ceiling",
  },
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** Per file (with forward slashes, from the repository's root), the bare calls and their lines. */
function bareCalls(): Record<string, { calls: number; lines: string[] }> {
  const found: Record<string, { calls: number; lines: string[] }> = {};
  for (const root of SOURCES) {
    for (const file of sourceFiles(join(ROOT, root))) {
      const key = toPosix(relative(ROOT, file));
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
        if (DEFINITION.test(line) || /^\s*import /.test(line)) return;
        const n = (line.match(CALL) ?? []).length;
        if (n === 0) return;
        if (WORDS.test([lines[i - 2] ?? "", lines[i - 1] ?? "", line].join(" "))) return;
        const entry = found[key] ?? { calls: 0, lines: [] };
        entry.calls += n;
        entry.lines.push(`${i + 1}: ${t.slice(0, 120)}`);
        found[key] = entry;
      });
    }
  }
  return found;
}

describe("A01 fix-up 2: no CHF figure is printed without the words for under a centime", () => {
  it("each file keeps only the bare formatter calls this sweep read, each for its reason", () => {
    const found = bareCalls();
    for (const [file, { calls, lines }] of Object.entries(found)) {
      const kept = KEPT[file];
      expect(
        kept,
        `${file} formats CHF without moneyWords/aboutWords/chfMicroWords/chfWordsAt: an amount above zero under a centime would read "CHF 0.00". Wrap it, or add the file here with the reason it never is:\n${lines.join("\n")}`,
      ).toBeDefined();
      expect(
        calls,
        `${file}: ${calls} bare CHF formatter calls, ${kept?.calls} kept (${kept?.why}). A new one, or a fixed site put back:\n${lines.join("\n")}`,
      ).toBe(kept?.calls);
    }
    // A file wrapped since (or gone) leaves the list.
    for (const file of Object.keys(KEPT))
      expect(found[file], `${file} has no bare call any more: take it off KEPT`).toBeDefined();
  });

  it("the guard sees a bare call and the words that wrap one", () => {
    expect("Spent: formatChf(n), chfOf(u, rate)".match(CALL)).toHaveLength(2);
    expect(WORDS.test("Spent: chfMicroWords(n)")).toBe(true);
    expect(WORDS.test("moneyWords(chfOf(n, rate), n)")).toBe(true);
    expect(DEFINITION.test("export function chfOf(usdMicro: number) {")).toBe(true);
  });
});
