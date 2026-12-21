#!/bin/sh
# dev only: rebuild fix28.py from fix27.py (convert W1-W4's asserts, then edits28_1.py, which runs edits28_2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I -W ignore $D/convert28.py $S/check27/fix27.py $S/check28/fix28.py
python3 -I $D/edits28_1.py $S/check28/fix28.py
