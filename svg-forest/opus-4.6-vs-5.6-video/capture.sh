#!/bin/zsh
# the sounds the 5.6 game asked for, then every frame of both halves, about 3 min. ./capture.sh [out dir]
S=(open green train ring); for s in $S; do node calls.mjs $s & done; wait
for s in $S; do node sides.mjs R $s 1 ${1:-f} & node sides.mjs L $s 1 ${1:-f} & done; wait
