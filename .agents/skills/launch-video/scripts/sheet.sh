#!/usr/bin/env bash
set -euo pipefail
slug=${1:?usage: sheet.sh <slug> <seconds,...>}
times=${2:?give comma-separated video seconds, e.g. 1,4.5,9}
here=$(cd "$(dirname "$0")" && pwd)
command -v ffmpeg >/dev/null || { echo "ffmpeg is not on PATH. Install ffmpeg: brew install ffmpeg on macOS, or your package manager's ffmpeg on Linux." >&2; exit 1; }
dir=$(node "$here/workdir.mjs" assemble "$slug")
out=${3:-$dir/sheet.png}
rm -rf "$dir/probe"
node "$here/capture.mjs" "$dir/story.html" "$dir/probe" --at "$times"
n=$(ls "$dir/probe"/*.png | wc -l)
cols=$(( n < 3 ? n : 3 )); rows=$(( (n + cols - 1) / cols ))
ffmpeg -hide_banner -loglevel error -y -reinit_filter 0 -pattern_type glob -i "$dir/probe/*.png" \
  -vf "format=rgb24,scale=960:-1,tile=${cols}x${rows}:padding=8:color=0x333333" -frames:v 1 -update 1 "$out"
echo "sheet -> $out ($n frames; full-size frames in $dir/probe)"
