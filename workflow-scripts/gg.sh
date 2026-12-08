#!/bin/bash
# usage: gg.sh BUNDLE pattern [paths...]
B=baf7376939779c1e2177f532dfc860b6435aedc1
BUN=$1; shift; PAT=$1; shift
PATHS="$@"; [ -z "$PATHS" ] && PATHS="apps packages services scripts testenv tests evals docs .github AGENTS.md"
files=$(git -C /home/user/Forerunner grep -l -I -e "$PAT" $B -- $PATHS | sed "s/^$B://")
python3 -I - "$BUN" $files <<'PY'
import json,sys
p=json.load(open('/tmp/frbench/step5-bundle-plan-v8.json'))
bun=sys.argv[1]
def where(path):
    out=[]
    for b in p['bundles']:
        for k in ['files','test_files','sweep_hit_files']:
            for x in b.get(k) or []:
                f=x if isinstance(x,str) else x['file']
                if f==path: out.append(b['id']+':'+{'files':'E','test_files':'T','sweep_hit_files':'S'}[k])
        for x in b.get('conditional_files') or []:
            if x['file']==path: out.append(b['id']+':C')
        for x in b.get('read_only_files') or []:
            if x['file']==path: out.append(b['id']+':RO')
    return out
for f in sys.argv[2:]:
    w=where(f)
    mark='   ' if any(x.startswith(bun+':') for x in w) else '!! '
    print(mark+f, w)
PY
