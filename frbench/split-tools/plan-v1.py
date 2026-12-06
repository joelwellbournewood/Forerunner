# Builds the split plan (JSON for gen.cjs) from topics.py and optional moves.
# Usage: python3 plan.py <out.json>
import json, sys
sys.path.insert(0, "/tmp/frbench/split-tools")
from topics import T

assert sorted(T) == list(range(239)), "every describe exactly once"

FILES = [
    ("core", ["Here: every screen's read call in the shape the screen parses, GET /health, the",
              "setup assistant's profile, your agent's name, Settings → Sandbox (Docker) and a",
              "project name another project has."]),
    ("sessions", ["Here: sessions (Start, Stop, Stop all, Quit, the Sessions list, the session page,",
                  "continuations and what a session that ended says)."]),
    ("tasks", ["Here: tasks (the Tasks tab, the task drawer, dependencies, Cancel, Redo, briefs and",
               "plans, Inbox actions on a task)."]),
    ("github", ["Here: GitHub (pull requests, merges, the feed, take-over and Work together, kept",
                "work, the Done line and the Last result)."]),
    ("money", ["Here: money (budgets, caps, estimates, the start check, CHF at the day's rate)."]),
    ("credentials", ["Here: Claude credentials (no key, keys and the subscription, limits, the",
                     "chooser, research on the web)."]),
    ("chat", ["Here: chat and the Inbox's cards (questions, suggestions, change cards, replies)."]),
    ("devices", ["Here: your own devices and records (another computer, refused settings keys and",
                 "starts, a project this computer does not have)."]),
    ("words", ["Here: the words routes and commands say (polish-words, polish-screens, w15-words,",
               "the commands' refusals)."]),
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
