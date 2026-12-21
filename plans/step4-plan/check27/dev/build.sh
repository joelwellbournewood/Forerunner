#!/bin/sh
# dev only: rebuild fix27.py from fix26.py (convert V1-V6's asserts, then edits27_1.py, which runs edits27_2.py)
set -e
D=$(dirname "$0"); S=$D/../..
python3 -I -W ignore $D/convert27.py $S/check26/fix26.py $S/check27/fix27.py
python3 -I $D/edits27_1.py $S/check27/fix27.py
