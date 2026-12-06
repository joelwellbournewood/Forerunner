# Usage: python3 find.py <substring> [...]: titles containing each substring, with top index and topic.
import json, sys
sys.path.insert(0, "/tmp/frbench/split-tools")
from topics import T
titles = json.load(open("/tmp/frbench/split-titles.json"))
tops = [t for t in titles if t["kind"] == "describe" and t["depth"] == 1]
for q in sys.argv[1:]:
    print(f"== {q}")
    for t in titles:
        if q.lower() in t["title"].lower():
            print(f"   {t['top']:3} {T[t['top']]:11} {t['kind'][:4]} {t['title'][:150]}")
