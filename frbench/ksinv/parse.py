import re, sys, os, json, glob

ANSI = re.compile(r'\x1b\[[0-9;]*m')
FILE_RE = re.compile(r'^(\S+Z)\s+([✓❯×↓])\s+unit\s+(\S+\.test\.ts)\s+\(([^)]*)\)(?:\s+(\d+)ms)?')
CASE_RE = re.compile(r'^(\S+Z)\s+([✓×↓])\s+generates a keystore with keytool.*?(\d+)ms')

def parse(path):
    d = {"log": os.path.basename(path), "files": []}
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = ANSI.sub("", line).rstrip("\r\n")
            m = re.search(r'Complete job name: (.*)', line)
            if m: d["job"] = m.group(1)
            m = re.search(r'^\S+Z Version: (\d{8}\.\S+)$', line)
            if m and "image" not in d and "." in m.group(1) and m.group(1).count(".") >= 1 and line.find("Version") > 0:
                d.setdefault("versions", []).append(m.group(1))
            m = re.search(r'Image Release: .*tag/(\S+)', line)
            if m: d["image"] = m.group(1)
            m = re.search(r'> vitest run --project unit "--shard=(\d)/2"', line)
            if m: d["shard"] = int(m.group(1))
            m = re.search(r'^(\S+Z)\s+Start at\s+(\S+)', line)
            if m: d["start_at"] = m.group(2)
            m = re.search(r'Duration\s+([\d.]+)s', line)
            if m: d["duration_s"] = float(m.group(1))
            m = re.search(r'Test Files\s+(.*)', line)
            if m: d["test_files"] = m.group(1).strip()
            m = re.search(r'^(\S+Z) .*git checkout --progress --force (?:-B \S+ )?(\S+)', line)
            if m: d["checkout"] = m.group(2)
            m = FILE_RE.match(line)
            if m:
                ts, mark, f, info, ms = m.groups()
                d["files"].append({"ts": ts, "mark": mark, "file": f, "info": info, "ms": int(ms) if ms else None})
            m = CASE_RE.match(line)
            if m:
                d["case_ms"] = int(m.group(3)); d["case_mark"] = m.group(2); d["case_ts"] = m.group(1)
    for i, f in enumerate(d["files"]):
        if f["file"] == "scripts/android-keystore.test.ts":
            d["ks_file_ms"] = f["ms"]; d["ks_ts"] = f["ts"]; d["ks_index"] = i
    d["nfiles"] = len(d["files"])
    return d

if __name__ == "__main__":
    out = [parse(p) for p in sorted(glob.glob(sys.argv[1]))]
    json.dump(out, open(sys.argv[2], "w"), indent=1)
    for d in out:
        print(d["log"], d.get("job"), d.get("image"), d.get("checkout", "")[:12], d.get("start_at"), d.get("duration_s"),
              d.get("nfiles"), d.get("test_files"), "KS:", d.get("ks_file_ms"), d.get("case_ms"), d.get("case_mark"), d.get("ks_ts"), d.get("ks_index"))
