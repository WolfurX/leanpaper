#!/bin/bash
# shoot.sh [Comp ...]: screenshot each preview of the harness at its pinned width and marker height
# into shots/<Comp>.png. One headless browser at a time, each call under the shared lock.
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"
names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  for d in project/components/*/; do [ -f "$d/preview.html" ] && names+=("$(basename "$d")"); done
fi
for n in "${names[@]}"; do
  line="$(head -1 "project/components/$n/preview.html")"
  w="$(sed -n 's/.*width=\([0-9]*\).*/\1/p' <<<"$line")"; [ -n "$w" ] || w=960
  h="$(sed -n 's/.*height=\([0-9]*\).*/\1/p' <<<"$line")"
  # a viewport under about 200px high stalls the capture on this machine (seen 2026-12-01 at 132 and 129px),
  # so short previews are shot in a 320px viewport: the extra rows show the desk ground only
  [ "$h" -ge 320 ] || h=320
  flock "$HOME/.cache/rook-tmp/brave.lock" timeout 90 /home/rizki/wiki/bin/brave-shot "tools/harness/$n.html" "shots/$n.png" "${w}x${h}" 1500 || echo "FAILED $n"
done
