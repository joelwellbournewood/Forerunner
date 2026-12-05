import json,glob,re,os,statistics
ansi=re.compile(r'\x1b\[[0-9;]*m')
data={}
order=[]
for jf in glob.glob('jobs-*.json'):
  for jb in json.load(open(jf)).get('jobs',[]):
    if jb['name']!='check (windows-latest)': continue
    lf=f"log-{jb['id']}.txt"
    if not os.path.exists(lf): continue
    lines=ansi.sub('',open(lf,encoding='utf-8',errors='replace').read()).splitlines()
    for i,l in enumerate(lines):
      if re.search(r'packages/runtime/test/loop-docs\.test\.ts \(\d+ tests',l):
        cases={}
        for k in lines[i+1:i+45]:
          k=k.split('Z',1)[1] if 'Z ' in k[:30] else k
          mm=re.match(r'\s+[✓×↓]\s+(.*?)\s+(\d+)ms',k)
          if mm: cases[mm.group(1)[:50]]=int(mm.group(2))
        key=(jb['started_at'][:16],jb['head_sha'][:8],jb['run_attempt'])
        data[key]=cases; break
keys=sorted(data)
allc=list(data[keys[-1]].keys())
print('case'.ljust(52),' '.join(k[1][:6] for k in keys[-8:]),' med_before')
pre=[k for k in keys if k[0]<'2026-12-05T05']
for c in allc:
  vals=[data[k].get(c) for k in keys[-8:]]
  pv=[data[k][c] for k in pre if c in data[k]]
  med=statistics.median(pv) if pv else None
  print(c[:52].ljust(52),' '.join(str(v).rjust(6) for v in vals), med)
