#!/usr/bin/env bash
# Гифки праздников: 24 кадра, 800×600, 12 кадров в секунду. Нужны @resvg/resvg-js (NODE_PATH) и ffmpeg.
# bash src/prazdniki.sh            - все
# bash src/prazdniki.sh avto       - заставки обычных постов (avto-*.gif)
# bash src/prazdniki.sh mir        - знакомство с миром (mir-*.gif): рисунки игры и имена из mir.json
# bash src/prazdniki.sh mama hell  - только эти. Кадры остаются во временной папке.
set -euo pipefail
cd "$(dirname "$0")"; OUT=../../wall; T=$(mktemp -d); export T
L=${*:-$(node prazdniki.js)}; P=prazdnik
[ "$L" = avto ] && { L=$(node prazdniki.js avto); P=avto; }
[ "$L" = mir ] && { L=$(node prazdniki.js mir); P=mir; }
for n in $L; do for f in $(seq 0 23); do echo "$n $f"; done; done | xargs -P "$(nproc)" -L1 bash -c 'node prazdniki.js "$0" "$1" "$T/$0-$(printf %02d "$1").png"'
for n in $L; do echo "$n"; done | xargs -P "$(nproc)" -I{} ffmpeg -nostdin -v error -y -framerate 12 -i "$T/{}-%02d.png" -filter_complex "split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" -loop 0 "$OUT/$P-{}.gif"
echo "$T"
