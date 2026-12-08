#!/bin/sh
# start N node busy loops for S seconds
N=$1; S=$2
for i in $(seq 1 $N); do timeout $S node -e 'for(;;){}' & done
wait
