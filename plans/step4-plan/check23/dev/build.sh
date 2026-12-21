#!/bin/sh
# dev only: rebuild fix23.py from fix22.py (convert Q1-Q8's asserts, then edits1.py, which runs edits2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I $D/convert.py $S/check22/fix22.py $S/check23/fix23.py
python3 -I $D/edits1.py $S/check23/fix23.py
