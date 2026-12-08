export const meta = {
  name: 'winfix-gitconfig-paths',
  description: 'Fix the Windows-only CI failure in helpers-copy.test.ts (planted git config with unescaped Windows paths) and sweep for the same pattern; independent review. No merge, no push.',
  phases: [
    { title: 'Fix', detail: 'portable config paths in the test; sweep tests and product code that write git config files' },
    { title: 'Review', detail: 'independent: the case still fails when the backstop is weakened; the planted text parses as git config with Windows paths; sweep complete' },
    { title: 'Fix again', detail: 'only if the review found a blocker' },
    { title: 'Review again', detail: 'only after Fix again' },
  ],
}

const REPO = '/home/user/Forerunner'
const BASE = 'baf7376939779c1e2177f532dfc860b6435aedc1'
const BRANCH = 'fix/win-gitconfig-paths'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const PROBLEM = `CI run 48009542949 on ${BASE} (the work branch claude/nifty-knuth-f9udt0 after the helpers-visible merge) failed one test on Windows only, in job "unit tests 2 of 2 (windows-latest)" (log saved at /tmp/frbench/ci-win-unit2-baf73769.log, lines 11387 and 18200-18225): packages/runtime/test/helpers-copy.test.ts > "helpers-core HL-5: the helper's standalone copy" > "nothing a config names runs at the patch: the person's global and the system's config, git's config variables and the copy's own git data plant hooks, a monitor, a filter the copy's .gitattributes names, an external diff and a text conversion; none runs (check2, never cut)". Error: "git core.hooksPath=C:\\Users\\RUNNER~1\\...\\forerunner-no-hooks failed: fatal: bad config line 9 in file C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\...\\worktrees\\helpers-git\\h/config" from packages/runtime/src/helpers/copy.ts:161. Cause found by the merge agent and the session lead: the test's planted config (the "planted" array, about lines 285-300) interpolates native paths (hooksPath, fsmonitor, attributesFile, clean, smudge, external, textconv, command), so on Windows a line reads "hooksPath = C:\\Users\\..."; in a git config file a backslash starts an escape and "\\U" is invalid, so git rejects the whole file. The case came with 7188a2e9 (helpers-visible fix-up) and never ran on Windows before the push. The product's own overrides are passed with -c on the command line (copy.ts about lines 120-135) and are not parsed as a config file.`

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch claude/nifty-knuth-f9udt0 at ${BASE}) is a desktop app (Linux and Windows) that runs AI specialists; a helper works in a sealed copy and helperPatch (packages/runtime/src/helpers/copy.ts) builds its patch with git while making sure nothing a git config names (hooks, fsmonitor, filters, external diff, textconv) runs. That guarantee is never cut (security, writing to the person's work).
${PROBLEM}

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A test counts only if it can fail. Never weaken, skip (no skipIf(win32)), retry or loosen a test, and never raise a timeout, to make it pass. The fixed case must keep every marker assertion and must still fail when the backstop it covers is weakened.
- Machine: 16 GB, 4 CPUs. One heavy command at a time: prefix pnpm install, every test run and tsc over a package with \`flock /tmp/frbench/heavy.lock\`.
- This machine is Linux: you cannot run Windows. Prove Windows-safety by construction and by a check git itself makes: write the exact config text the test produces for a Windows-style path (e.g. C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\x\\h) to a file and run \`git config -f <file> --list\`: it must parse, and the values must be paths Git for Windows accepts (forward slashes, or quoted with doubled backslashes).
- Stand-in only; never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. Never print a secret.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. Update docs/maintainers/testing.md if you add a test helper others should use.
- Never push, never open a pull request, never touch ${REPO}'s working tree or its checked-out branch. Never git add -N.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' }, head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    sweep: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, line: { type: 'string' }, verdict: { type: 'string' } }, required: ['file', 'verdict'] } },
    windows_proof: { type: 'string' },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'sweep', 'windows_proof', 'validation'],
}
const LENS = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    weakenings: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, result: { type: 'string' } }, required: ['what', 'result'] } },
    windows_proof: { type: 'string' },
    notes: { type: 'string' },
  },
  required: ['verdict', 'blocking', 'non_blocking', 'weakenings', 'windows_proof'],
}

const fixPrompt = (items, from, work) => `${COMMON}
You fix it. You run in a fresh git worktree (your current directory). Set up: \`git checkout -B ${work} ${from}\` (never check out ${BRANCH} itself), \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`.
Do:
1. ${items}
2. Sweep, with git grep at your HEAD, every place that writes text git will read as a config file or a gitdir/attributes file with an interpolated path: tests (packages/*/test, apps/*/test, services/*/test, testenv, scripts) and product code (packages/*/src, apps/*/src, services/*/src, apps/desktop if any): patterns such as "[core]", "hooksPath", "\\tclean =", "smudge", "textconv", "external =", "attributesFile", "gitdir:", "[include]", "path =", "[safe]", "directory =", "credential", "helper =", and writeFileSync/fs.writeFile to a path ending in config, .gitconfig or .gitmodules. For each hit, say whether a Windows path could reach it unescaped (verdict) and fix every one that can, the same way. Product code that writes a git config with a native path is a real Windows bug: fix it with a failing test first.
3. Put the conversion in one small shared test helper if more than one test needs it (and a product helper if product code needs it), with a unit test that feeds it a Windows-style path and checks the git config -f round trip.
4. Show on Linux that the fixed case still fails when the backstop is weakened (e.g. drop core.hooksPath or the filter overrides in copy.ts's command line): run it, see it fail for the right reason, restore, git status clean.
Commit (message \`helpers-core: planted git config paths parse on Windows (HL-5)\` or as fits, a body with the CI failure, the root cause, the sweep and how Windows safety was proven, ending with these two lines:
${TRAILER}
). Then run under the heavy lock: pnpm check, and the UI suite only if you changed apps/ui. All green. \`git branch -f ${BRANCH} HEAD\` (after every commit too), nothing uncommitted. Return the report.`

const reviewPrompt = (from, head, report) => `${COMMON}
You review, independently and skeptically, the fix ${from}..${head} on ${BRANCH}. You did not write it. Its report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktree (\`git -C ${REPO} worktree add --detach /tmp/frbench/winfix-review ${head}\`), install with the heavy lock, remove it at the end.
1. Read the diff whole. Is the fixed case identical in what it asserts (every marker, every planted source), and does it plant the same things on Windows as on Linux?
2. The Windows proof: generate the exact planted config text the test produces when its paths are Windows-style (call the helper, or reproduce the test's string building with a fake C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\... home), write it, and run \`git config -f <file> --list\`: it must parse, and each value must be a path Git for Windows resolves to the intended file. Also try a path with a space and one with a "#" or ";" if the helper claims to handle them.
3. Weakenings (Linux): drop the hooks override, the filter overrides, the fsmonitor override, the diff/textconv overrides in copy.ts one at a time; the case must fail each time for the right reason; restore; git status clean.
4. The sweep: re-run it yourself with git grep at ${head} and say whether any place that writes a git config, gitdir or attributes file with a native path was missed, in tests or product code.
5. Run under the heavy lock: pnpm check.
Verdict fix-needed only for an assertion lost, a weakening not caught, a Windows path that still would not parse, or a missed place. Everything else is non_blocking.`

phase('Fix')
const fix = await agent(fixPrompt('Make the planted config in packages/runtime/test/helpers-copy.test.ts valid on Windows: every interpolated path written in a form Git for Windows parses and resolves (forward slashes are simplest; quoting with doubled backslashes also works). Keep every assertion and every planted source. Check the other planted texts in the same file (the .git file, .gitattributes, hook scripts) for the same problem.', BASE, 'winfix-work-1'), { label: 'fix:winfix', phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix || !/^[0-9a-f]{40}$/.test(String(fix.head_sha)) || fix.head_sha === BASE) return { fix, review: null, verdict: 'no-fix-head' }

phase('Review')
const review = await agent(reviewPrompt(BASE, fix.head_sha, fix), { label: 'review:winfix', phase: 'Review', schema: LENS })
if (!review) return { fix, review: null, verdict: 'review-missing', head: fix.head_sha }
if (review.verdict === 'pass') return { fix, review, verdict: 'pass', head: fix.head_sha }

phase('Fix again')
const fix2 = await agent(fixPrompt(`Fix these review findings: ${JSON.stringify(review.blocking)}`, fix.head_sha, 'winfix-work-2'), { label: 'fix2:winfix', phase: 'Fix again', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix2 || !/^[0-9a-f]{40}$/.test(String(fix2.head_sha)) || fix2.head_sha === fix.head_sha) return { fix, review, fix2, verdict: 'no-fix2-head', head: fix.head_sha }

phase('Review again')
const review2 = await agent(reviewPrompt(fix.head_sha, fix2.head_sha, fix2), { label: 'review2:winfix', phase: 'Review again', schema: LENS })
return { fix, review, fix2, review2, verdict: review2 && review2.verdict === 'pass' ? 'pass' : 'fix-needed', head: fix2.head_sha }
