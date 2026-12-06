#!/bin/bash
# Rewrites the references from HEAD's text, then applies the hand edits.
set -euo pipefail
cd /tmp/frbench/wt-sk-stopfix
node /tmp/frbench/split-tools/refs.cjs . /tmp/frbench/split-plan.json /tmp/frbench/split-titles.json /tmp/frbench/split-refs-overrides.json /tmp/frbench/split-refs-report.json --write $(cat /tmp/frbench/split-refs-files.txt)
python3 /tmp/frbench/split-tools/post-edits.py . /tmp/frbench/split-plan.json /tmp/frbench/split-timing.json
python3 /tmp/frbench/split-tools/reflow.py /tmp/frbench/wt-sk-stopfix
