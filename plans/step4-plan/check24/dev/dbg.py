"""dev only: turn the assert at a line into a diff print, run, show the first difference."""
import sys, re, subprocess
f = "check24/fix24.py"; n = int(sys.argv[1])
L = open(f).read().split("\n")
st = L[n-1]
assert st.startswith("assert "), st
# collect the statement lines
j = n
while True:
    try:
        compile("\n".join(L[n-1:j]) , "x", "exec"); break
    except SyntaxError:
        j += 1
stmt = "\n".join(L[n-1:j])
body = stmt[len("assert "):]
a, b = body.split(" == ", 1)
new = ("_a = " + a + "\n_b = (" + b + ")\nimport difflib as _d\n"
       "print('A len', len(_a), 'B len', len(_b))\n"
       "_i = next((k for k in range(min(len(_a), len(_b))) if _a[k] != _b[k]), None)\n"
       "print('first diff at', _i); print('A:', repr(_a[max(0,(_i or 0)-150):(_i or 0)+250])); print('B:', repr(_b[max(0,(_i or 0)-150):(_i or 0)+250]))\n"
       "raise SystemExit('DBG')")
L[n-1:j] = [new]
open("check24/fix24_dbg.py", "w").write("\n".join(L))
