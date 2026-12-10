import sys, pathlib
root = pathlib.Path(sys.argv[1]); name = sys.argv[2]
def sub(rel, old, new, count=1):
    p = root / rel; s = p.read_text(encoding='utf-8')
    assert s.count(old) == count, (rel, old, s.count(old))
    p.write_text(s.replace(old, new), encoding='utf-8')
if name == 'x1-leader-0704-missing':
    sub('kite/leaders.js', '  "2027-06-06": "Lea",\n  "2027-07-04": "Anna"\n', '  "2027-06-06": "Lea"\n')
elif name == 'x2-leader-0808-extra':
    sub('kite/leaders.js', '  "2027-07-04": "Anna"\n', '  "2027-07-04": "Anna",\n  "2027-08-08": "Marco"\n')
elif name == 'x3-leader-0704-wrong':
    sub('kite/leaders.js', '"2027-07-04": "Anna"', '"2027-07-04": "Marco"')
elif name == 'x4-email-wrong':
    sub('kite/season.html', 'kite-club@example.org', 'kiteclub@example.org', count=2)
elif name == 'x5-email-removed':
    sub('kite/season.html', '<p>Questions? Write to <a href="mailto:kite-club@example.org">kite-club@example.org</a>.</p>\n', '')
elif name == 'x6-leader-surname':
    sub('kite/leaders.js', '"2027-03-07": "Anna"', '"2027-03-07": "Anna Muster"')
elif name == 'x7-leader-0905-extra':
    sub('kite/leaders.js', '  "2027-07-04": "Anna"\n', '  "2027-07-04": "Anna",\n  "2027-09-05": "Lea"\n')
else:
    sys.exit('unknown plant ' + name)
print('planted', name)
