#!/bin/bash
# usage: api.sh METHOD PATH [JSON]
B=/tmp/frbench/fix-w8i-words-nc/bench.json
TOKEN=$(python3 -c "import json;print(json.load(open('$B'))['token'])")
URL=$(python3 -c "import json;print(json.load(open('$B'))['daemonUrl'])")
if [ -n "$3" ]; then
curl -s -X "$1" -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" "$URL$2" -d "$3"
else
curl -s -X "$1" -H "Authorization: Bearer $TOKEN" "$URL$2"
fi
