#!/bin/sh
# dev only: rebuild fix26.py from fix25.py (convert U1-U5's asserts, then edits26_1.py, which runs edits26_2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I -W ignore $D/convert26.py $S/check25/fix25.py $S/check26/fix26.py
python3 -I $D/edits26_1.py $S/check26/fix26.py
