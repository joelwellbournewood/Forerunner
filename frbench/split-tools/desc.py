# Reads split-describes.txt: index -> (title, lines).
import re
def describes():
    out = {}
    for l in open('/tmp/frbench/split-describes.txt', encoding='utf-8'):
        m = re.match(r"\s*(\d+)\s+(\d+)\s+(\d+)-\s*(\d+)\s+(\d+) (.*)$", l.rstrip('\n'))
        out[int(m.group(1))] = (m.group(6), int(m.group(5)))
    return out
