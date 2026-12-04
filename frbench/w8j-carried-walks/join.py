p = '/tmp/frbench/w8j-carried-walks/carried-walk.cjs'
s = open(p).read()
s = s[: s.index('function runStop() {')]
s += open('/tmp/frbench/w8j-carried-walks/tail.cjs').read()
open(p, 'w').write(s)
print('ok')
