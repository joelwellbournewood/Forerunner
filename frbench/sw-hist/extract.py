import json,glob,re,os
ansi=re.compile(r'\x1b\[[0-9;]*m')
rows=[]
for jf in glob.glob('jobs-*.json'):
  for jb in json.load(open(jf)).get('jobs',[]):
    if jb['name']!='check (windows-latest)': continue
    lf=f"log-{jb['id']}.txt"
    if not os.path.exists(lf): continue
    txt=ansi.sub('',open(lf,encoding='utf-8',errors='replace').read())
    lines=txt.splitlines()
    filet=None;case=None;c57=None;c57r=None;fails=[]
    for i,l in enumerate(lines):
      m=re.search(r'packages/runtime/test/loop-docs\.test\.ts \((\d+) tests[^)]*\) (\d+)ms',l)
      if m and filet is None:
        filet=int(m.group(2))
        for k in lines[i+1:i+45]:
          mm=re.search(r'amendment 2\): a repository project.* (\d+)ms$',k)
          if mm: case=int(mm.group(1))
          mm=re.search(r"status stays in the app: no status pull request, the Docs tab reads it \(C-57, w8-status-write\)\s+(\d+)ms$",k)
          if mm: c57=int(mm.group(1))
          mm=re.search(r"still clones and refreshes.*\(C-57 review\)\s+(\d+)ms$",k)
          if mm: c57r=int(mm.group(1))
          if '×' in k: fails.append(k.split('Z',1)[1].strip()[:110])
      if ' FAIL ' in l and 'loop-docs' in l: fails.append('FAIL:'+l[30:150])
    # amendment case first-line when fast (no ms printed?) 
    rows.append((jb['run_id'],jb['head_sha'][:8],jb['run_attempt'],jb['conclusion'],filet,case,c57,c57r,fails,jb['started_at']))
rows.sort(key=lambda r:r[9])
for r in rows: print(*r[:8], r[9][:16], r[8][:2])
