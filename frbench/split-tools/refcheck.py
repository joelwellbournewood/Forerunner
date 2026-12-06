# Checks that the reference rewrite and the re-wrap changed nothing but the file names: each
# changed file's HEAD text and working text, with every real-daemon file name replaced by one
# token, comment prefixes at line starts dropped and whitespace collapsed, are equal. Files with
# hand edits (post-edits.py) are listed apart.
import re, subprocess, sys
repo = sys.argv[1]
HAND = {"AGENTS.md", ".github/pull_request_template.md", ".github/workflows/ci.yml",
        "apps/ui/test/browser-imports.test.ts", "docs/maintainers/validation.md",
        "docs/maintainers/testing.md", "docs/maintainers/apps.md"}
NAME = re.compile(r"(?:apps/ui/)?(?:test/)?real-daemon(?:-(?:\*|<topic>|[a-z-]+))?\.test\.ts|real-daemon-harness\.ts")
def norm(s):
    s = NAME.sub("RD", s)
    s = re.sub(r"\n[ \t]*(?:\*(?!/)|//|#)?[ \t]*", " ", s)
    return re.sub(r"\s+", " ", s)
files = subprocess.run(["git", "diff", "--name-only", "--diff-filter=M"], cwd=repo,
                       capture_output=True, text=True, check=True).stdout.split()
same, diff = [], []
for f in files:
    old = subprocess.run(["git", "show", f"HEAD:{f}"], cwd=repo, capture_output=True, text=True,
                         check=True).stdout
    new = open(f"{repo}/{f}", encoding="utf-8").read()
    (same if norm(old) == norm(new) else diff).append(f)
print(f"names only: {len(same)} files")
for f in diff:
    print(("hand-edited: " if f in HAND else "OTHER CHANGE: ") + f)
