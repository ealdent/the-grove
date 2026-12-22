#!/bin/zsh
# contact sheet: tile.sh <tag> <cols> <width>
d=scout/$1; n=$(ls $d/*.jpg | wc -l | tr -d ' '); c=${2:-3}; r=$(( (n + c - 1) / c )); ffmpeg -y -v error -framerate 1 -pattern_type glob -i "$d/*.jpg" -vf "scale=${3:-600}:-2,tile=${c}x${r}:padding=4:color=0x222222" -frames:v 1 -q:v 3 scout/$1.jpg && echo scout/$1.jpg $n
