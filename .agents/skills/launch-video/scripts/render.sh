#!/usr/bin/env bash
set -euo pipefail
slug=${1:?usage: render.sh <slug> [name]}
name=${2:-got-skills-$slug}
here=$(cd "$(dirname "$0")" && pwd)
for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null || { echo "$tool is not on PATH. Install ffmpeg: brew install ffmpeg on macOS, or your package manager's ffmpeg on Linux." >&2; exit 1; }
done
dir=$(node "$here/workdir.mjs" assemble "$slug")
frames=$(mktemp -d "$dir/frames.XXXXXX")
trap 'rm -rf "$frames"' EXIT
node "$here/capture.mjs" "$dir/story.html" "$frames"
ffmpeg -hide_banner -loglevel error -y -reinit_filter 0 -framerate 30 -i "$frames/f%04d.png" \
  -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart "$dir/$name.tmp.mp4"
mv "$dir/$name.tmp.mp4" "$dir/$name.mp4"
cp "$(ls "$frames"/f*.png | tail -1)" "$dir/outro.png"
ffprobe -v error -show_entries format=duration:stream=width,height,r_frame_rate -of default=nw=1 "$dir/$name.mp4"
echo "video -> $dir/$name.mp4, outro -> $dir/outro.png"
