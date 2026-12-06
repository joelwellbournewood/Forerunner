# Builds the split plan (JSON for gen.cjs) from topics.py and optional moves.
# Usage: python3 plan.py <out.json>
import json, sys
sys.path.insert(0, "/tmp/frbench/split-tools")
from topics import T

assert sorted(T) == list(range(239)), "every describe exactly once"

FILES = [
    ("core", ["Here: every screen's read call in the shape the screen parses, GET /health, the",
              "setup assistant's profile, your agent's name, Settings → Sandbox (Docker), Claude",
              "credentials (no key, keys and the subscription, limits, the chooser, research on",
              "the web), your own devices and records (another computer, refused settings keys",
              "and starts, a project this computer does not have) and the words routes and",
              "commands say."]),
    ("sessions", ["Here: sessions (Start, Stop, Stop all, Cancel, the Sessions list, the session",
                  "page, continuations and what a session that ended says)."]),
    ("quit", ["Here: Quit and the service stopping (what Quit waits for and says, a push or a",
              "sync it cuts short, the daemon starting again)."]),
    ("tasks", ["Here: tasks and chat (the Tasks tab, the task drawer, checks, dependencies,",
               "briefs and plans, the Inbox's cards and answers, the conversation)."]),
    ("start-check", ["Here: the money a start needs (the start check, the estimates and the plan",
                     "card's figure, the start line, the month's cap before a start)."]),
    ("budgets", ["Here: budgets and caps (a pause at a budget, the month's cap, the CHF the",
                 "person sets at the day's rate, what was spent)."]),
    ("merge", ["Here: Merge in the app (the press, its refusals, a pull request closed or merged",
               "on GitHub before it)."]),
    ("takeout", ["Here: Open this version and Take this work out, and the lines that write to the",
                 "person's work across a restart."]),
    ("repository", ["Here: a project's repository (the link, this computer's copy and a task's",
                    "folder, Work together, the take-over, the status issue, the GitHub feed,",
                    "repository create)."]),
    ("github-waits", ["Here: work that waits for GitHub (kept work, waiting pull requests, Mark",
                      "done, the Done line, the Last result, the header's count)."]),
    ("skills", ["Here: skills (a project's repository skills, sources, search, Fetch, updates,",
                "Remove, and the agents that load them)."]),
]

HEADER = [
    "// Shared helpers of the real-daemon files (`real-daemon-*.test.ts`): each was a top-level",
    "// declaration of `real-daemon.test.ts` before it was split into files vitest runs in",
    "// parallel, and is exported here unchanged. A helper keeps no state between files.",
]

def main(out):
    plan = {"harness": "real-daemon-harness.ts", "harnessHeader": HEADER, "files": []}
    for name, comment in FILES:
        idx = sorted(i for i, t in T.items() if t == name)
        assert idx, name
        plan["files"].append({"name": f"real-daemon-{name}.test.ts", "comment": comment, "describes": idx})
    json.dump(plan, open(out, "w"), indent=1, ensure_ascii=False)
    print({f["name"]: len(f["describes"]) for f in plan["files"]})

main(sys.argv[1])
