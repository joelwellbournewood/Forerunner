# Hand-written edits after refs.cjs: the places that tell a person or an agent where a route's
# real-daemon case goes, the CI notes, and the browser-imports claim.
# Usage: python3 post-edits.py <repo> <plan.json> <timing.json>
# timing.json: {"longest": [name, seconds], "before_alone": s, "suite_before": [s,s,s],
#               "suite_after": [s,s,s], "files": {name: seconds}, "cases": {name: n}}
#               (may be {} before measuring)
import json, os, sys

repo, plan_file, timing_file = sys.argv[1:4]
plan = json.load(open(plan_file))
timing = json.load(open(timing_file)) if os.path.exists(timing_file) else {}
file_of = {}
for f in plan["files"]:
    for i in f["describes"]:
        file_of[i] = f["name"]


def edit(rel, old, new, count=1):
    p = os.path.join(repo, rel)
    s = open(p, encoding="utf-8").read()
    n = s.count(old)
    if n != count:
        raise SystemExit(f"{rel}: expected {count} of {old[:80]!r}, found {n}")
    s = s.replace(old, new)
    open(p, "w", encoding="utf-8").write(s)



edit(
    "AGENTS.md",
    """- **The real daemon, not only the stand-in.** A new or changed route gets a case in
  `apps/ui/test/real-daemon.test.ts`, and `apps/ui/test/fake-daemon.ts` changes in the same
  commit.""",
    """- **The real daemon, not only the stand-in.** A new or changed route gets a case in the
  `apps/ui/test/real-daemon-<topic>.test.ts` file of its topic (listed in
  `docs/maintainers/testing.md`, "The real-daemon files"), and `apps/ui/test/fake-daemon.ts`
  changes in the same commit.""",
)

edit(
    ".github/pull_request_template.md",
    "- [ ] New or changed routes: a case in `apps/ui/test/real-daemon.test.ts`, the fake daemon updated",
    "- [ ] New or changed routes: a case in the `apps/ui/test/real-daemon-<topic>.test.ts` file of its topic, the fake daemon updated",
)

edit(
    ".github/workflows/ci.yml",
    """  # The UI's and the approvals web's suites (jsdom). Their length is one file's:
  # apps/ui/test/real-daemon.test.ts (658 cases) took 18 to 27 minutes, and vitest runs a file
  # on one worker. No Postgres: no suite here reads FORERUNNER_TEST_PG.""",
    """  # The UI's and the approvals web's suites (jsdom). Vitest runs a file on one worker, so the
  # step lasts at least as long as the longest file: the real daemon's cases were one file
  # (apps/ui/test/real-daemon.test.ts, 18 to 27 minutes here) until W8j-ci-uiwinsplit split them
  # into apps/ui/test/real-daemon-*.test.ts, which run side by side (docs/maintainers/testing.md,
  # "The real-daemon files"). No Postgres: no suite here reads FORERUNNER_TEST_PG.""",
)

edit(
    "apps/ui/test/browser-imports.test.ts",
    """    // The real daemon's files run in Node and are not walked.
    expect(jsdomTestFiles().some((f) => f.endsWith("real-daemon.test.ts"))).toBe(false);""",
    """    // The real daemon's files run in Node and are not walked: none of them, now that its cases
    // are split by topic into real-daemon-*.test.ts (W8j-ci-uiwinsplit), and there are such files.
    const realDaemon = /real-daemon[^/\\\\]*\\.test\\.ts$/;
    expect(filesOf(UI_TEST).filter((f) => realDaemon.test(f)).length).toBeGreaterThanOrEqual(8);
    expect(jsdomTestFiles().filter((f) => realDaemon.test(f))).toEqual([]);""",
)

edit(
    "docs/maintainers/apps.md",
    """  `test/fixtures.ts`, the handler in `test/fake-daemon.ts`, a round-trip assertion plus a
  malformed-body rejection in `test/client.test.ts`, and the call in
  `test/real-daemon.test.ts` (the read sweep, or a flow of its own). A route the daemon does
  not serve yet goes into `PROPOSED_ROUTES` with its schema in `contracts.ts` and""",
    f"""  `test/fixtures.ts`, the handler in `test/fake-daemon.ts`, a round-trip assertion plus a
  malformed-body rejection in `test/client.test.ts`, and the call in the
  `test/real-daemon-<topic>.test.ts` file of its topic (the read sweep in
  `test/{file_of[0]}`, or a flow of its own; `testing.md`, "The real-daemon
  files"). A route the daemon does not serve yet goes into `PROPOSED_ROUTES` with its schema
  in `contracts.ts` and""",
)

edit(
    "docs/maintainers/validation.md",
    """3. **The real daemon, not only the stand-in.** A new or changed daemon route gets a case in
   `apps/ui/test/real-daemon.test.ts`, which runs the UI's client against the real daemon. The""",
    """3. **The real daemon, not only the stand-in.** A new or changed daemon route gets a case in
   the `apps/ui/test/real-daemon-<topic>.test.ts` file of its topic (listed in `testing.md`,
   "The real-daemon files"), which runs the UI's client against the real daemon. The""",
)
edit(
    "docs/maintainers/validation.md",
    "| Rule 3: `real-daemon.test.ts`; contract schemas parse the real answer |",
    "| Rule 3: `real-daemon-*.test.ts`; contract schemas parse the real answer |",
)
edit(
    "docs/maintainers/validation.md",
    "- [ ] Checks every new route against `real-daemon.test.ts` and the fake.",
    "- [ ] Checks every new route against the `real-daemon-*.test.ts` files and the fake.",
)

# testing.md: the present-tense CI note, the flake notes that name a case or a helper, and the
# section on the files.
edit(
    "docs/maintainers/testing.md",
    """`--shard` divides files, not cases: a job is never shorter than its longest file. Today that is
`real-daemon.test.ts` for `app tests (ubuntu-latest)` and `dependent-branches-merge.test.ts` for""",
    """`--shard` divides files, not cases: a job is never shorter than its longest file. That was
`real-daemon.test.ts` for `app tests (ubuntu-latest)` until it was split (below) and is
`dependent-branches-merge.test.ts` for""",
)
edit(
    "docs/maintainers/testing.md",
    """W8h-flake-win: the Desktop app workflow's UI suite on windows-latest failed now and then in
apps/ui/test/real-daemon.test.ts since W8g""",
    f"""W8h-flake-win: the Desktop app workflow's UI suite on windows-latest failed now and then in
apps/ui/test/real-daemon.test.ts (the case is in {file_of[1]} since the split)
since W8g""",
)
edit(
    "docs/maintainers/testing.md",
    """  integration tests. The whole step slowed with the runner, not one file: the App tests step lasts
  as long as `apps/ui/test/real-daemon.test.ts` (658 cases, one file, so one vitest worker), which
  took 1101, 1160, 1525 and 1609 seconds in those four runs (1160 and 1525 on the same commit).""",
    """  integration tests. The whole step slowed with the runner, not one file: the App tests step lasted
  as long as `apps/ui/test/real-daemon.test.ts` (658 cases, one file, so one vitest worker; split
  since, "The real-daemon files" below), which took 1101, 1160, 1525 and 1609 seconds in those
  four runs (1160 and 1525 on the same commit).""",
)
edit(
    "docs/maintainers/testing.md",
    "`untilAgentFree(rt, client)` (real-daemon.test.ts) now waits for the state the case means, the",
    "`untilAgentFree(rt, client)` (real-daemon-harness.ts) now waits for the state the case means, the",
)

rows = []
for f in plan["files"]:
    secs = timing.get("files", {}).get(f["name"])
    rows.append(
        f"| `{f['name']}` | {' '.join(f['comment']).removeprefix('Here: ').rstrip('.')} | {len(f['describes'])} | {timing.get('cases', {}).get(f['name'], '')} | {'' if secs is None else round(secs)} |"
    )
table = "\n".join(rows)
before_alone = timing.get("before_alone")
sb = timing.get("suite_before", [])
sa = timing.get("suite_after", [])
fmt = lambda xs: ", ".join(str(round(x)) for x in xs)
measured = ""
if sb and sa:
    alone_sum = sum(timing["files"].values())
    lo = min(timing["files"].values())
    measured = f"""
The files were grouped by the seconds each describe took inside the old file on the
development machine (4 CPUs, so 3 vitest workers): 94 to 145 s a file. Alone they take
{round(lo)} to {round(timing['longest'][1])} s ({round(alone_sum)} s in all, where the old file took
{round(before_alone)} s: the same describes run faster in a short file). The whole UI suite took
{fmt(sb)} s in three runs before the split and {fmt(sa)} s in three runs after; its longest files
are now `two-installs-feed-tail.test.ts` and `two-installs.test.ts` (about 220 and 195 s), not a
real-daemon file.
"""


import re as _re, textwrap as _tw


def wrap_md(text):
    # Wraps each prose paragraph at 100 columns (code spans kept whole); tables and headings stay.
    out = []
    for para in text.split("\n\n"):
        lines = para.split("\n")
        if any(l.startswith(("|", "#")) for l in lines) or not para.strip():
            out.append(para)
            continue
        joined = " ".join(l.strip() for l in lines)
        keep = _re.sub(r"`[^`]*`", lambda m: m.group(0).replace(" ", "\x00"), joined)
        keep = _re.sub(r"(\d) (?=s\b)", "\\1\x00", keep)
        wrapped = _tw.fill(keep, width=100, break_long_words=False, break_on_hyphens=False)
        out.append(wrapped.replace("\x00", " "))
    return "\n\n".join(out)

section = f"""
### The real-daemon files (W8j-ci-uiwinsplit, 2026-12-06)

The UI's client against the real daemon (rule 3 of `validation.md`) was one file,
`apps/ui/test/real-daemon.test.ts`: 239 top-level describes, 49692 lines. Vitest runs a
file on one worker, so `app tests (ubuntu-latest)` and the Desktop app workflow's UI suite on
windows-latest lasted at least as long as that file, whatever the number of workers: in the
Desktop app workflow it took 1420 s on ubuntu-latest (at 54776bf5) and 3324 s and 2587 s on
windows-latest (at 54776bf5 and d639a9e5). Its describes are now in files by topic, which
vitest runs side by side; the helpers they share are exported from
`apps/ui/test/real-daemon-harness.ts` (no test there). Every file starts with
`// @vitest-environment node` (`browser-imports.test.ts` checks that none is a jsdom file) and
sets up only what its own describes set up: each describe or case composes its own runtime on a
home of its own under the system's temporary folder and ends it, as before, and no describe
reads state another one leaves, so no case reads another file's state.

| File | Topic | Describes | Cases | Seconds alone (Linux) |
| --- | --- | --- | --- | --- |
{table}
{measured}
A new or changed route gets its case in the file of its topic; a case that fits none goes in
`{file_of[0]}`. A file that grows much longer than the others is split the same way: whole
describes move, word for word, and the harness keeps the shared helpers. To find a describe or
case that an older note, ADR or status entry names in `real-daemon.test.ts`, search its title:
`grep -l "<title>" apps/ui/test/real-daemon-*.test.ts`.

The split was checked this way (scripts kept with the round's notes, not in the repository): the
sorted full names of every case before and after are the same list; every describe, case and
hook is the same text byte for byte under the same describe path; the counts of `expect` calls are
the same in total and per describe; and every helper in the harness is the old text with
`export ` put before it (one signature was re-wrapped by the formatter to fit the line).
"""
edit(
    "docs/maintainers/testing.md",
    """after 319); when either nears its limit, split the file.
""",
    f"""after 319); when either nears its limit, split the file.
{wrap_md(section.strip(chr(10)))}
""".replace("split the file.\n###", "split the file.\n\n###"),
)
print("post-edits applied")
