import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";

/**
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0128). `formatUsd` says an
 * amount to the nearest cent, so an amount above zero under a cent reads "$0.00" or "$0.01"; a
 * person reads "less than $0.01" there, which `usdWords`, `usdWordsFirst`, `aboutUsd` and
 * `shareWords` say. A figure printed without them says money that was spent as none: the critic's
 * session review did it, and the sweep found the same in the session log's review, start and joined
 * lines, the drawer's run line, the switch lines, a plan's approval steps, the chat's facts, the
 * calibration notice, the model watch, the summary's correction and the email's Cost. This guard
 * counts, per source file, the plain formatter's calls with none of those words on their line or
 * the two before it, and holds each file to the calls that were read and kept, each for the reason
 * given: a new plain call, or a fixed site put back, fails here. The behaviour at each fixed site is
 * tested in under-a-centime-a01.test.ts, session-review-inbox, the critic's
 * session-review-a01-fixup2 and the email command tests.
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
const CALL = /\b(?:formatUsd|formatUsdShort|formatAmount)\(/g;
const WORDS = /\b(?:usdWords|usdWordsFirst|aboutUsd|shareWords)\(/;
const DEFINITION = /^\s*(?:export )?(?:function|const) (?:formatUsd|formatUsdShort|formatAmount)\b/;

/** The calls each file keeps, and why no amount above zero reads $0.00 there. */
const KEPT: Record<string, { calls: number; why: string }> = {
  "packages/runtime/src/conversation/depth.ts": {
    calls: 1,
    why: 'an "at most", rounded up to whole cents',
  },
  "packages/runtime/src/daemon/event-lines.ts": {
    calls: 2,
    why: "the session's budget the person set, and a UsdAmount pair the oversize words say with usdWords",
  },
  "packages/runtime/src/daemon/oversize-view.ts": {
    calls: 1,
    why: "a UsdAmount pair: `about` and `plain` in oversize-words say it with aboutUsd and usdWords",
  },
  "packages/runtime/src/daemon/plan-tasks.ts": {
    calls: 2,
    why: "UsdAmount pairs for the oversize and review-may-wait words, which say them with usdWords",
  },
  "packages/runtime/src/daemon/run-words.ts": {
    calls: 1,
    why: "the monthly check's own budget, a configured figure",
  },
  "packages/runtime/src/daemon/server.ts": {
    calls: 2,
    why: "a task budget's UsdAmount pair, and what is left of a budget, already cut to whole cents (leftMoney)",
  },
  "packages/runtime/src/daemon/settings-view.ts": {
    calls: 2,
    why: "the app's own defaults, whole dollars",
  },
  "packages/runtime/src/daemon/start-gate.ts": {
    calls: 3,
    why: "the start's budget the person set and what is left of the month's cap, whole cents",
  },
  "packages/runtime/src/daemon/views.ts": {
    calls: 1,
    why: "what is left of a budget, already cut to whole cents",
  },
  "packages/runtime/src/models/fast-mode.ts": {
    calls: 1,
    why: "a price per million tokens from the price table, not an amount spent",
  },
  "packages/runtime/src/notifications/producers.ts": {
    calls: 2,
    why: "a cap the person typed, whole cents",
  },
  "packages/runtime/src/session/result.ts": {
    calls: 3,
    why: "UsdAmount pairs the oversize words say with usdWords",
  },
  "packages/runtime/src/session/start-missed.ts": {
    calls: 3,
    why: "what is left of the month's cap, cut to whole cents, and the formatter the caller gives (usdWords)",
  },
  "packages/runtime/src/setup/francs-in-records.ts": {
    calls: 1,
    why: "a figure of an older record, written in whole cents",
  },
  "packages/runtime/src/setup/francs-to-dollars.ts": {
    calls: 2,
    why: "a limit the person set, in whole cents",
  },
  "packages/runtime/src/setup/plan-allowance.ts": {
    calls: 1,
    why: "an allowance the person typed",
  },
  "packages/commands/src/change-card.ts": {
    calls: 1,
    why: "a budget the change sets, typed in whole cents",
  },
  "packages/commands/src/commands/budget.ts": {
    calls: 5,
    why: "a budget the person set or sets, whole cents",
  },
  "packages/commands/src/commands/session.ts": {
    calls: 3,
    why: "the start's budget the person set, whole cents",
  },
  "packages/commands/src/commands/settings.ts": {
    calls: 2,
    why: "a session cap and an amount the person typed",
  },
  "packages/commands/src/commands/task.ts": {
    calls: 1,
    why: "a task's budget the person typed",
  },
  "apps/ui/src/mobile/change-card.ts": {
    calls: 5,
    why: "a budget on a change card, typed in whole cents",
  },
  "apps/ui/src/mobile/screens/RemoteScreen.tsx": {
    calls: 1,
    why: "an amount the person typed",
  },
  "apps/ui/src/pages/PlanAllowanceSection.tsx": {
    calls: 1,
    why: "an allowance the person typed",
  },
  "apps/ui/src/pages/SessionPage.tsx": {
    calls: 2,
    why: "a line's part in whole cents above zero; under a cent the page says less than $0.01",
  },
  "apps/ui/src/pages/SettingsFields.tsx": {
    calls: 4,
    why: "budgets and limits the person typed, and the run budget's fixed most",
  },
  "apps/ui/src/pages/SettingsPage.tsx": {
    calls: 2,
    why: "a setting's amount, typed in whole cents",
  },
  "apps/ui/src/pages/SetupPage.tsx": {
    calls: 2,
    why: "the caps the person types at setup",
  },
  "apps/ui/src/pages/UpdatesPage.tsx": {
    calls: 1,
    why: "the eval budget, a configured ceiling",
  },
  "apps/ui/src/pages/project/StartSessionDialog.tsx": {
    calls: 1,
    why: "the budget field's own figure, whole cents",
  },
  "apps/ui/src/pages/project/TaskDrawer.tsx": {
    calls: 1,
    why: "the budget field's own figure, whole cents",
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

describe("A01 fix-up 2: no dollar figure is printed without the words for under a cent", () => {
  it("each file keeps only the bare formatter calls this sweep read, each for its reason", () => {
    const found = bareCalls();
    for (const [file, { calls, lines }] of Object.entries(found)) {
      const kept = KEPT[file];
      expect(
        kept,
        `${file} formats an amount without usdWords/usdWordsFirst/aboutUsd/shareWords: an amount above zero under a cent would read "$0.00". Wrap it, or add the file here with the reason it never is:\n${lines.join("\n")}`,
      ).toBeDefined();
      expect(
        calls,
        `${file}: ${calls} bare formatter calls, ${kept?.calls} kept (${kept?.why}). A new one, or a fixed site put back:\n${lines.join("\n")}`,
      ).toBe(kept?.calls);
    }
    // A file wrapped since (or gone) leaves the list.
    for (const file of Object.keys(KEPT))
      expect(found[file], `${file} has no bare call any more: take it off KEPT`).toBeDefined();
  });

  it("the guard sees a bare call and the words that wrap one", () => {
    expect("Spent: formatUsd(n), formatUsdShort(u), formatAmount(m)".match(CALL)).toHaveLength(3);
    expect("Spent: usdWords(n)".match(CALL)).toBeNull();
    for (const words of ["usdWords(n)", "usdWordsFirst(n)", "aboutUsd(n)", "shareWords(parts)"])
      expect(WORDS.test(`Spent: ${words}`)).toBe(true);
    expect(DEFINITION.test("export function formatUsd(micro: number): string {")).toBe(true);
  });
});
