#!/bin/sh
# dev only: rebuild fix22.py from fix21.py (convert P1-P6's asserts, then edits1.py, which runs edits2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I $D/convert.py $S/check21/fix21.py $S/check22/fix22.py
python3 -I $D/edits1.py $S/check22/fix22.py
