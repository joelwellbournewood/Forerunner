#!/bin/sh
# dev only: rebuild fix24.py from fix23.py (convert S1-S8's asserts, then edits24_1.py, which runs edits24_2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I -W ignore $D/convert24.py $S/check23/fix23.py $S/check24/fix24.py
python3 -I $D/edits24_1.py $S/check24/fix24.py
