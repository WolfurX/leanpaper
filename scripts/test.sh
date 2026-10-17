#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 -I vectors/gen.py --check
(cd program && cargo test -p leanpaper --lib)
node --test worker/test
