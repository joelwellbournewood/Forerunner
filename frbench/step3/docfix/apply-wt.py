import sys
root='/tmp/frbench/step3/docfix-wt/'
def rep(path, old, new):
    p=root+path; s=open(p).read()
    assert s.count(old)==1, (path, old[:60], s.count(old))
    open(p,'w').write(s.replace(old,new))
rep('CHANGELOG.md',
'''- The session log's "Skills for this run" line no longer cuts a long skills source mid-word with
  no mark ("from C:\\\\Users\\\\…\\\\kite-s at 1376a8f"). A source over 80 characters now keeps its end
  after "…", so a long Windows folder path still names the repository and the folder (F20).''',
'''- The session log's "Skills for this run" line no longer cuts a long skills source mid-word with
  no mark (on Windows it ended "\\\\kite-s at 1376a8f"). A source over 80 characters now keeps its
  end after "…", so a long Windows folder path still names the repository and the folder
  (U-099, F20).''')
rep('CHANGELOG.md',
'''Overview keeps its Merge button (F19, ADR 0111);''',
'''Overview keeps its Merge button (U-102, F19, ADR 0111);''')
rep('docs/maintainers/extensions.md',
'''across a restart with the git host down, with and without their files kept; the run line; the tampered name's line)''',
'''across a restart with the git host down, with and without their files kept; the run line; a place over 80 characters keeps its end after "…"; the tampered name's line)''')
rep('docs/status/UPDATE-LOG.md',
'''    "F20" and `state/test/task-skills-seen.test.ts`.
''',
'''    "F20" and `state/test/task-skills-seen.test.ts`. On Windows CI the run's line cut the
    folder's long path at 80 characters with no mark (it ended "\\\\kite-s at 1376a8f"), so the
    repository fell out of the line; a source over 80 characters now keeps its end after "…"
    (`skillPlaceWords`, `runtime/src/skills/record.ts`), and the case "a place longer than 80
    characters keeps its end" in `runtime/test/skills-find-restart.test.ts` pins the words
    (failed before with the line CI printed).
''')
print("applied")
