#!/bin/sh
# dev only: rebuild fix25.py from fix24.py (convert T1-T9's asserts, then edits25_1.py, which runs edits25_2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I -W ignore $D/convert25.py $S/check24/fix24.py $S/check25/fix25.py
python3 -I $D/edits25_1.py $S/check25/fix25.py
