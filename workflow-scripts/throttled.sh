#!/bin/bash
# usage: throttled.sh <quota_us per 100ms period> <cmd...>
Q=$1; shift
CG=/sys/fs/cgroup/cpu/frw8hst
echo 100000 > $CG/cpu.cfs_period_us
echo $Q > $CG/cpu.cfs_quota_us
echo $$ > $CG/cgroup.procs
exec "$@"
