p = '/tmp/frbench/w8j-carried-walks/carried-walk.cjs'
s = open(p).read()

def rep(old, new, n=1):
    global s
    assert s.count(old) == n, (old, s.count(old))
    s = s.replace(old, new)

rep('''function installHook() {
  fs.mkdirSync(gate, { recursive: true });
  const bare = path.join(benchDir, "githost", "bench", "seeded.git");
  if (!fs.existsSync(bare)) throw new Error(`no stand-in repository at ${bare}`);
  fs.writeFileSync(''', '''function installHook() {
  fs.mkdirSync(gate, { recursive: true });
  for (const repo of ["seeded", "empty"]) installHookIn(repo);
}

function installHookIn(repo) {
  const bare = path.join(benchDir, "githost", "bench", `${repo}.git`);
  if (!fs.existsSync(bare)) throw new Error(`no stand-in repository at ${bare}`);
  fs.writeFileSync(''')
rep('''async function pulls() {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/seeded/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state }));
}''', '''async function pulls(repo = "seeded") {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/${repo}/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state }));
}''')
rep('''/** Branches fr/* on the stand-in's bench/seeded, read from its files (the stand-in may be gone). */
function branchesOnGithub() {
  const bare = path.join(benchDir, "githost", "bench", "seeded.git");''', '''/** Branches fr/* on the stand-in's repository, read from its files (the stand-in may be gone). */
function branchesOnGithub(repo) {
  const bare = path.join(benchDir, "githost", "bench", `${repo}.git`);''')
rep('''async function planProject(title) {''', '''async function planProject(title, repo) {''')
rep('''    repos: ["bench/seeded"],''', '''    repos: [`bench/${repo}`],''')
rep('''async function holdThenStop(page, projectId, part, script, extra) {''', '''async function holdThenStop(page, projectId, repo, part, script, extra) {''')
rep('''  log(`${part}: branches fr/* on GitHub`, { branches: branchesOnGithub() });''', '''  log(`${part}: branches fr/* on GitHub`, { branches: branchesOnGithub(repo) });''')
rep('''  const projectId = await planProject("Notes site");
  const second = await planProject("Notes site two");''', '''  const projectId = await planProject("Notes site", "seeded");
  const second = await planProject("Notes site two", "empty");''')
rep('''holdThenStop(page, projectId, "A restart",''', '''holdThenStop(page, projectId, "seeded", "A restart",''')
rep('''holdThenStop(page, second, "C stop",''', '''holdThenStop(page, second, "empty", "C stop",''')
open(p, 'w').write(s)
print('ok')
