#!/bin/sh
# usage: api.sh <route>
B=/tmp/frbench/review-w8j-chf-budgets/bench.json
TOK=$(python3 -c "import json;print(json.load(open('$B'))['token'])")
URL=$(python3 -c "import json;print(json.load(open('$B'))['daemonUrl'])")
curl -s -H "Authorization: Bearer $TOK" "$URL$1"
