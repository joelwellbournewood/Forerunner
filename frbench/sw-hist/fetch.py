import json,glob,subprocess,os,re,sys
rs=[]
for f in sorted(glob.glob('runs-*.json')):
  rs+=json.load(open(f))['workflow_runs']
ci=[r for r in rs if r['name']=='CI' and r['run_number']>=int(sys.argv[1])]
out=[]
for r in ci:
  jf=f"jobs-{r['id']}.json"
  if not os.path.exists(jf):
    j=subprocess.run(['gh','api',f"repos/joelwellbournewood/Forerunner/actions/runs/{r['id']}/jobs?filter=all&per_page=100&page=1"],capture_output=True,text=True)
    open(jf,'w').write(j.stdout)
  jobs=json.load(open(jf)).get('jobs',[])
  for jb in jobs:
    if jb['name']!='check (windows-latest)': continue
    lf=f"log-{jb['id']}.txt"
    if not os.path.exists(lf):
      l=subprocess.run(['gh','api',f"repos/joelwellbournewood/Forerunner/actions/jobs/{jb['id']}/logs"],capture_output=True)
      open(lf,'wb').write(l.stdout)
    print(r['run_number'],r['head_sha'][:8],jb['id'],jb['run_attempt'],jb['conclusion'],os.path.getsize(lf),flush=True)
