#!/bin/bash
# slice.sh <png> <width> <step>: cut a tall screenshot into pieces <step> px high, left <width> px, beside the original.
set -eu
src="$1"; w="${2:-800}"; step="${3:-1500}"
h=$(magick identify -format '%h' "$src"); n=0; y=0
while [ "$y" -lt "$h" ]; do
  magick "$src" -crop "${w}x${step}+0+${y}" +repage "${src%.png}-$(printf '%02d' $n).png"
  n=$((n+1)); y=$((y+step))
done
echo "$n pieces"
