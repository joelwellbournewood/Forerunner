"""Dev tool (not a deliverable): make a check-only base for fix22.py from fix21.py.
Converts each plain assert in fix21's P1-P6 region into chk_try(lambda: (<test>), '<tag>')."""
import ast, sys
src_path, out_path = sys.argv[1], sys.argv[2]
src = open(src_path).read()
lines = src.split("\n")
tree = ast.parse(src)
a0 = lines.index("# check 21: P1-P6 (real helpers: every old text is asserted before it is replaced)") + 1
a1 = lines.index("# ---- end of check 21's P1-P6 ----") + 1
REGIONS = [(a0, a1, "fix21 assert: ")]
edits = []
for node in ast.walk(tree):
    if not isinstance(node, ast.Assert):
        continue
    for a, b, pre in REGIONS:
        if a <= node.lineno <= b:
            break
    else:
        continue
    first = lines[node.lineno - 1]
    assert first[:node.col_offset].strip() == "", node.lineno
    last = lines[node.end_lineno - 1]
    rest = last[node.end_col_offset:].strip()
    assert rest == "" or rest.startswith("#"), (node.lineno, rest)
    test_src = ast.get_source_segment(src, node.test)
    tag = pre + " ".join(test_src.split())[:90]
    ind = first[:node.col_offset]
    new = ind + "chk_try(lambda: (" + test_src + "), " + repr(tag) + ")" + (("  " + rest) if rest else "")
    edits.append((node.lineno, node.end_lineno, new))
for lo, hi, new in sorted(edits, reverse=True):
    lines[lo - 1:hi] = new.split("\n")
open(out_path, "w").write("\n".join(lines))
print(len(edits), "asserts converted")
