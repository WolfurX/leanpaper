#!/bin/bash
# measure.sh: rebuild the harness, measure every preview at its pinned width and print the MEASURE lines.
# One headless browser at a time: the call sits under the shared lock.
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
python3 -I "$here/tools/make-harness.py" "$here" >&2
flock "$HOME/.cache/rook-tmp/brave.lock" /home/rizki/wiki/bin/brave-eval "$here/tools/harness/index.html" 1200x900 "document.getElementById('measure').textContent" 4500
