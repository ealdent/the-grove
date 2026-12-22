#!/bin/zsh
# out/mix.wav -> out/master.wav: a little glue, a limiter, and a loudness reading. [SECS=30] ./master.sh [gain dB]
G=${1:-0}
ffmpeg -v error -y -i out/mix.wav -af "volume=${G}dB,highshelf=f=6500:g=2:t=q:w=.6,acompressor=threshold=-15dB:ratio=1.7:attack=22:release=200:knee=6,alimiter=limit=0.83:attack=2:release=80:level=disabled" -t ${SECS:-30} -ar 48000 -c:a pcm_s24le -fs 40M out/master.wav
ffmpeg -hide_banner -nostats -i out/master.wav -af ebur128=peak=true:framelog=quiet -f null - 2>&1 | grep -E "^ *(I|LRA|Peak|Threshold):" | tr '\n' ' '; echo
