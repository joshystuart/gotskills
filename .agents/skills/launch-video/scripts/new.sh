#!/usr/bin/env bash
set -euo pipefail
slug=${1:?usage: new.sh <slug> <scenario>}
scenario=${2:?usage: new.sh <slug> <scenario>}
here=$(cd "$(dirname "$0")" && pwd)
story=$(node "$here/workdir.mjs" new "$slug" "$scenario")
echo "$story is ready: add one <iframe data-beat> per beat, then write setup() and placeCursor()"
