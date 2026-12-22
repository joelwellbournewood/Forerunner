# R4-01 steps 6-8 (U-114 step 7): while the task runs, the driver (as the person, user frp) watches for
# <task folder>/.git/forerunner-local-only.json and, once it reads state "in", changes "source" to
# /tmp/fr-other and saves (write a new file, then rename, as an editor saves). Logs the note's
# source, state, taskTitle and file names only (the note holds hashes, no content). Run as frp.
# Usage: python3 -I r4-localonly-watch.py <task id> <max_min>
import json, os, sys, time, datetime
tid, maxmin = sys.argv[1], float(sys.argv[2])
if not all(c in "0123456789abcdef-" for c in tid) or len(tid) != 36: sys.exit("bad task id")
note = f"/home/frp/fr-4/worktrees/{tid}/.git/forerunner-local-only.json"
log = open(f"/tmp/frbench/step4/logs/r4/localonly-watch-{tid[:8]}.log", "a")
def w(s):
    log.write(datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")[:-4] + "Z " + s + "\n"); log.flush()
w(f"armed pid {os.getpid()} uid {os.getuid()} note {note}")
end = time.time() + maxmin * 60
edited = False; seen = False
while time.time() < end:
    if os.path.exists(note):
        try:
            m = json.load(open(note))
        except Exception as e:
            time.sleep(0.05); continue
        if not seen:
            seen = True
            w(f"note seen: source {m.get('source')!r} state {m.get('state')!r} taskTitle {m.get('taskTitle')!r} files {sorted((m.get('files') or {}).keys())} at {m.get('at')}")
        if not edited and m.get("state") == "in":
            before = m.get("source")
            m["source"] = "/tmp/fr-other"
            tmp = note + ".r4edit"
            with open(tmp, "w") as f: f.write(json.dumps(m))
            os.rename(tmp, note)
            edited = True
            m2 = json.load(open(note))
            w(f"EDITED: source {before!r} -> {m2.get('source')!r} (state {m2.get('state')!r})")
    elif seen:
        w("note gone (copied back or removed by Forerunner)")
        break
    time.sleep(0.2)
else:
    w(f"max time {maxmin} min reached; seen {seen} edited {edited}")
w(f"end: seen {seen} edited {edited}; /tmp/fr-other holds {sorted(os.listdir('/tmp/fr-other'))}")
