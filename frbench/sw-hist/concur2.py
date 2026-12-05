import json,glob,re,os,statistics,sys
ansi=re.compile(r'\x1b\[[0-9;]*m')
t=sys.argv[1]; pats=sys.argv[2:]
for jf in sorted(glob.glob('jobs-*.json')):
  for jb in json.load(open(jf)).get('jobs',[]):
    if jb['name']!='check (windows-latest)': continue
    lf=f"log-{jb['id']}.txt"
    if not os.path.exists(lf): continue
    lines=ansi.sub('',open(lf,encoding='utf-8',errors='replace').read()).splitlines()
    out=[]
    for i,l in enumerate(lines):
      if re.search(re.escape(t)+r' \(\d+ tests',l):
        for p in pats:
          v=None
          for k in lines[i+1:i+120]:
            if p in k:
              mm=re.search(r'(\d+)ms$',k)
              v=mm.group(1) if mm else 'fast'
              break
          out.append(v)
        break
    print(jb['started_at'][:16],jb['head_sha'][:8],out)
