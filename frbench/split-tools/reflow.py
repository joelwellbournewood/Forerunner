# Re-wraps the prose and comment lines the reference rewrite pushed past 100 characters: the
# words past the limit move to the start of the paragraph's next line (cascading), or to a new
# line with the paragraph's indentation at its end (also when the next line was already past the
# limit, which is never re-wrapped). Tables, headings, code fences, code (not
# comments) and lines without a new real-daemon file name are left alone.
# Usage: python3 reflow.py <repo>   (acts on the files `git diff` lists as modified)
import os, re, subprocess, sys

W = 100
repo = sys.argv[1]
NEW = re.compile(r"real-daemon-(?:\*|<topic>|[a-z-]+)\.test\.ts|real-daemon-harness\.ts")
files = subprocess.run(["git", "diff", "--name-only"], cwd=repo, capture_output=True, text=True,
                       check=True).stdout.split()


def changed_lines(path):
    out = subprocess.run(["git", "diff", "-U0", "--", path], cwd=repo, capture_output=True,
                         text=True, check=True).stdout
    nums = set()
    for m in re.finditer(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", out, re.M):
        start, n = int(m.group(1)), int(m.group(2) or 1)
        nums.update(range(start, start + n))
    return nums


def break_at(line, lo, ticks=0):
    # The last space outside backticks with the text before it at most W long, after column lo
    # (ticks=1: the line starts inside a code span a line above opened).
    best = None
    for i, ch in enumerate(line):
        if ch == "`":
            ticks += 1
        elif ch == " " and ticks % 2 == 0 and i > lo and i <= W:
            best = i
    return best


def md_kind(line):
    s = line.strip()
    if not s:
        return "blank"
    if s.startswith("|") or s.startswith("#") or s.startswith("```") or s.startswith(">"):
        return "block"
    if re.match(r"([-*+]|\d+\.) ", s):
        return "item"
    return "text"


def md_indent(line):
    m = re.match(r"(\s*)(?:([-*+]|\d+\.) )?", line)
    ws, marker = m.group(1), m.group(2)
    return ws + (" " * (len(marker) + 1) if marker else "")


CMT = re.compile(r"^(\s*)(//\s?|\*\s|/\*\*\s|#\s)")


def cmt_prefix(line):
    m = CMT.match(line)
    if not m:
        return None
    ws, p = m.group(1), m.group(2)
    if p.startswith("/**"):
        return ws + " * "
    return ws + p if p.endswith(" ") else ws + p + " "


def cmt_continues(prefix, nxt):
    if nxt is None or not nxt.startswith(prefix):
        return False
    rest = nxt[len(prefix):]
    return bool(rest.strip()) and not rest.startswith(("@", "- ", "*/", " ")) and not nxt.strip().startswith("*/")


def reflow(path):
    p = os.path.join(repo, path)
    lines = open(p, encoding="utf-8").read().split("\n")
    md = path.endswith(".md")
    yml = path.endswith((".yml", ".yaml"))
    todo = sorted(changed_lines(path))
    fence = False
    in_fence = []
    for ln in lines:
        if ln.strip().startswith("```"):
            fence = not fence
            in_fence.append(True)
        else:
            in_fence.append(fence)
    moved = 0
    i_shift = 0
    for n in todo:
        i = n - 1 + i_shift
        if i >= len(lines) or len(lines[i]) <= W or not NEW.search(lines[i]):
            continue
        # A line that was past the limit before the rename stays one line, as it was: re-wrapping
        # it would rewrite text this change does not touch.
        if len(NEW.sub("real-daemon.test.ts", lines[i])) > W:
            continue
        while i < len(lines) and len(lines[i]) > W:
            line = lines[i]
            if md:
                if in_fence[i] or md_kind(line) not in ("text", "item"):
                    break
                lo = len(md_indent(line))
                cont = md_indent(lines[i]) if md_kind(line) == "item" else re.match(r"\s*", line).group(0)
                nxt = lines[i + 1] if i + 1 < len(lines) else None
                nxt_cont = nxt is not None and md_kind(nxt) == "text" and not in_fence[i + 1]
                nxt_cont = nxt_cont and len(nxt) <= W
            else:
                pre = cmt_prefix(line)
                if pre is None or (yml and not line.lstrip().startswith("#")):
                    break
                lo = len(pre)
                cont = pre
                nxt = lines[i + 1] if i + 1 < len(lines) else None
                nxt_cont = cmt_continues(pre, nxt) and len(nxt) <= W
            b = break_at(line, lo)
            if b is None:
                b = break_at(line, lo, 1)
            if b is None:
                break
            head, tail = line[:b].rstrip(), line[b + 1:].strip()
            lines[i] = head
            if nxt_cont:
                ws = re.match(r"\s*", nxt).group(0) if md else cont
                body = nxt[len(ws):]
                lines[i + 1] = ws + tail + " " + body
            else:
                lines.insert(i + 1, cont + tail)
                in_fence.insert(i + 1, False)
                i_shift += 1
            moved += 1
            i += 1
    if moved:
        open(p, "w", encoding="utf-8").write("\n".join(lines))
    return moved


total = 0
for f in files:
    if f.endswith((".md", ".ts", ".tsx", ".yml", ".mjs", ".cjs")) and os.path.exists(os.path.join(repo, f)):
        k = reflow(f)
        if k:
            print(f"{f}: {k} breaks")
        total += k
print("reflow:", total)
