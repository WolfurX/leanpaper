#!/usr/bin/env python3
"""Set each preview's @dsCard height to what it needs at the width the Design System page lays
it out at: the marker's own width=N when it has one (the page then lays the frame out exactly
N px wide and scales it down to its cell), else 576px.

  brave-eval tools/harness/index.html 1200x900 "document.getElementById('measure').textContent" 4000 | set-heights.py <design-system-dir>

Reads the MEASURE lines the harness index prints (tools/make-harness.py) and rewrites the
height in line 1 of project/components/<Comp>/preview.html. The cover is left alone: its
height is fixed by its layout. Prints what changed; run make-harness.py again afterwards and
measure once more. Adapted from an earlier design system's tools/set-heights.py.
"""
import json
import os
import re
import sys

unit = os.path.abspath(sys.argv[1])
seen = 0
raw = sys.stdin.read()
if raw.lstrip().startswith('"'):
    raw = json.loads(raw)  # brave-eval prints the text as one JSON string
for line in raw.splitlines():
    m = re.search(r"MEASURE (\w+) width=(\d+) marker=(\d+) need=(\d+)(.*)", line)
    if not m:
        continue
    name, width, marker, need, rest = m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4)), m.group(5)
    seen += 1
    if "OVER" in rest or "ERROR" in rest:
        print("LOOK  %s:%s" % (name, rest))
    if name == "Cover":
        continue
    p = os.path.join(unit, "project", "components", name, "preview.html")
    src = open(p, encoding="utf-8").read()
    first, body = src.split("\n", 1)
    wm = re.search(r"width=(\d+)", first)
    want = int(wm.group(1)) if wm else 576
    if width != want:
        sys.exit("%s was measured %dpx wide, its marker asks for %d" % (name, width, want))
    if need == marker:
        continue
    new = re.sub(r"height=\d+", "height=%d" % need, first)
    open(p, "w", encoding="utf-8").write(new + "\n" + body)
    print("%-14s %d -> %d" % (name, marker, need))
print("%d previews measured" % seen)
