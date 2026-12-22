#!/bin/zsh
# frames/ + out/master.wav -> the file to post: 1080p60 H.264 High, bt.709 limited range, closed GOP, faststart, capped at 25 Mbit/s. [SECS=30 FRAMES=1800 RATE=25M] ./encode.sh [frames] [out] [preset] [crf]
F=${1:-frames}; O=${2:-out/uncirculated-x-1080p60.mp4}; P=${3:-slow}; Q=${4:-15}
ffmpeg -v error -y -framerate 60 -start_number 0 -i $F/%05d.jpg -i out/master.wav -map 0:v -map 1:a -vf "scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p" \
 -c:v libx264 -preset $P -crf $Q -maxrate ${RATE:-25M} -bufsize 30M -profile:v high -level:v 4.2 -g 60 -keyint_min 30 -flags +cgop -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -x264-params "colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off:open-gop=0" \
 -c:a aac -b:a 256k -ar 48000 -ac 2 -movflags +faststart -t ${SECS:-30} -frames:v ${FRAMES:-1800} -fs 150M $O
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,color_range,color_space,color_primaries,color_transfer,bit_rate,nb_frames,sample_rate,channels -of default=nw=1 $O | tr '\n' ' '; echo
