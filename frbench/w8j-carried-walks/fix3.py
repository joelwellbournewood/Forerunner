p = '/tmp/frbench/w8j-carried-walks/carried-walk.cjs'
s = open(p).read()
old = '''  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
  log(`${part}: push held at GitHub`'''
new = '''  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
  let sessionId = id;
  if (!sessionId) {
    const listed = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
    const rows = Array.isArray(listed) ? listed : (listed.sessions ?? []);
    sessionId = rows[0]?.id ?? null;
    log(`${part}: the running session`, { session: sessionId, startAnswerKeys: Object.keys(s) });
  }
  log(`${part}: push held at GitHub`'''
assert s.count(old) == 1
s = s.replace(old, new)
old2 = '''  rm("hold");
  return id;
}'''
assert s.count(old2) == 1
s = s.replace(old2, '''  rm("hold");
  return sessionId;
}''')
open(p, 'w').write(s)
print('ok')
