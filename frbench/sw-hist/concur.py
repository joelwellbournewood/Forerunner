import json,glob,re,os,statistics,sys
ansi=re.compile(r'\x1b\[[0-9;]*m')
targets=sys.argv[1:]
res={}
for jf in glob.glob('jobs-*.json'):
  for jb in json.load(open(jf)).get('jobs',[]):
    if jb['name']!='check (windows-latest)': continue
    lf=f"log-{jb['id']}.txt"
    if not os.path.exists(lf): continue
    lines=ansi.sub('',open(lf,encoding='utf-8',errors='replace').read()).splitlines()
    key=(jb['started_at'][:16],jb['head_sha'][:8],jb['run_attempt'])
    res[key]={}
    for i,l in enumerate(lines):
      for t in targets:
        m=re.search(re.escape(t)+r' \((\d+) tests[^)]*\) (\d+)ms',l)
        if m and t not in res[key]:
          cases={}
          for k in lines[i+1:i+80]:
            k=k.split('Z',1)[1] if 'Z ' in k[:30] else k
            mm=re.match(r'\s+[✓×↓]\s+(.*?)\s+(\d+)ms$',k)
            if mm: cases[mm.group(1)[:60]]=int(mm.group(2))
            elif not re.match(r'\s+[✓×↓]',k): break
          res[key][t]=(int(m.group(2)),cases)
for key in sorted(res):
  print(key, ' '.join(f"{t.split('/')[-1]}={res[key].get(t,(None,))[0]}" for t in targets))
