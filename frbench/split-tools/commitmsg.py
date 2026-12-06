# Writes the commit message from split-timing.json and the plan.
import json
t = json.load(open("/tmp/frbench/split-timing.json"))
plan = json.load(open("/tmp/frbench/split-plan.json"))
rows = []
for f in plan["files"]:
    n = f["name"]
    rows.append(f"- apps/ui/test/{n}: {len(f['describes'])} describes, {t['cases'][n]} cases, "
                f"{round(t['files'][n])} s alone")
sb = ", ".join(str(round(x)) for x in t["suite_before"])
sa = ", ".join(str(round(x)) for x in t["suite_after"])
msg = f"""ui: split the real-daemon file into eleven files by topic (W8j-ci-uiwinsplit)

Why: vitest runs a test file on one worker, so the UI suite lasted at least as long as
apps/ui/test/real-daemon.test.ts, whatever the number of workers. The file held 239 top-level
describes and {sum(t['cases'].values())} cases and took {round(t['before_alone'])} s alone here (1420 s on ubuntu-latest, 3324 s and
2587 s on windows-latest in the Desktop app workflow). Root cause of the long step: one file,
so one worker, however many describes could run side by side. No behaviour changes and no case
failed before: this moves test code only.

The describes move word for word into eleven files that vitest runs in parallel, grouped by
topic and by the Linux seconds each took in the old file run alone on a6a1f155; the 25
top-level helpers move unchanged (with `export`) to apps/ui/test/real-daemon-harness.ts.
Every file keeps `// @vitest-environment node` and the old file's comment, and sets up only
what its own describes set up (each composes its own runtime on its own temporary home, as before):

{chr(10).join(rows)}

Checked: the sorted full names of every case are the same list before and after (672); each
describe, case and hook is the same text under the same describe path (239 describes, 865 case
and hook bodies, 0 differences); the expect calls are the same in number (4905 in the old file,
4902 in the new files and 3 in the harness's helpers); 24 helpers are byte for byte the old text
and one was re-wrapped by the formatter. Each new file passes alone, and the whole UI suite took
{sb} s in three runs before and {sa} s after on this 4-CPU machine.

browser-imports.test.ts now checks that no real-daemon-*.test.ts file is a jsdom file (and that
there are such files). AGENTS.md, validation.md rule 3, apps.md, the pull request template and
the ci.yml note say where a route's case goes now; testing.md, "The real-daemon files", lists
the files. The other mentions of the old file name in the maintainer docs and in code comments
name the new file that holds the describe they cite, or real-daemon-*.test.ts where they cite
several; one case title in contracts.test.ts names real-daemon-repository.test.ts.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
"""
open("/tmp/frbench/split-commit-msg.txt", "w").write(msg)
print(msg)
