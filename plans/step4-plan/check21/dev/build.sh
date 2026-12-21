#!/bin/sh
# dev only: rebuild the fix21 base from fix20.py (convert asserts, then edits1.py); later hand edits go in edits2.py
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I $D/convert.py $S/check20/fix20.py $S/check21/fix21.py
python3 -I $D/edits1.py $S/check21/fix21.py
