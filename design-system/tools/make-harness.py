#!/usr/bin/env python3
"""Build a local harness for the lean paper design system. Nothing here is published.

  make-harness.py <design-system-dir>

Writes <design-system-dir>/tools/harness/:
  tokens.css         tokens.json compiled the way the Design System page compiles it
                     (colour variables per theme, spacing/radius/other variables, --font-<key>,
                     a class per type style, @font-face per font file with no stretch descriptor)
  <Comp>.html        each components/<Comp>/preview.html with the preloads the page's preview
                     frame supplies (tokens.css, bundle.css, React, bundle.js) and every
                     /_blob/<id> address pointed at the local copy under project/assets/
  narrow.html        the same frames as the Design System page lays them out: a marker with
                     width=N pins the preview, the page lays the frame out exactly N px wide and
                     scales the whole picture down to its cell (576px here), never up
  index.html         every preview in a frame at its pinned width and marker height

React 18.3.1 is read from tools/harness/lib/. The blob map comes from project/design-system.json.
Adapted from an earlier design system's tools/make-harness.py.
"""
import json
import os
import re
import sys

unit = os.path.abspath(sys.argv[1])
proj = os.path.join(unit, "project")
out = os.path.join(unit, "tools", "harness")
os.makedirs(out, exist_ok=True)

doc = json.load(open(os.path.join(proj, "tokens.json")))


def alias(v):
    m = re.fullmatch(r"\{([^{}]+)\}", v.strip())
    return m.group(1) if m else None


def css_tokens():
    lines = []
    themes = [t["id"] for t in doc["color"]["themes"]]
    first = themes[0]

    def val(t, th):
        v = t["value"]
        if isinstance(v, dict):
            v = v.get(th, v.get(first))
        a = alias(v)
        return "var(--%s)" % a if a else v.lower() if v.startswith("#") else v

    lines.append(':root, [data-theme="%s"] {' % first)
    for t in doc["color"]["tokens"]:
        lines.append("  --%s: %s;" % (t["name"], val(t, first)))
    lines.append("}")
    for th in themes[1:]:
        body = []
        for t in doc["color"]["tokens"]:
            v = t["value"]
            has = isinstance(v, dict) and th in v
            first_v = v if isinstance(v, str) else v.get(first, "")
            if has or alias(first_v):
                body.append("  --%s: %s;" % (t["name"], val(t, th)))
        if body:
            lines.append('[data-theme="%s"] {' % th)
            lines += body
            lines.append("}")
    root = []
    for fam, body in doc.items():
        if fam in ("name", "version", "color", "type", "meta"):
            continue
        if isinstance(body, dict) and isinstance(body.get("tokens"), list):
            for t in body["tokens"]:
                root.append("  --%s: %s;" % (t["name"], t["value"]))
    for key, stack in doc["type"]["families"].items():
        root.append("  --font-%s: %s;" % (key, stack))
    lines.append(":root {")
    lines += root
    lines.append("}")
    for g in doc["type"]["groups"]:
        for s in g["styles"]:
            fam = s.get("family") or g.get("family")
            lines.append(".%s {" % s["name"])
            if fam:
                lines.append("  font-family: var(--font-%s);" % fam)
            lines.append("  font-size: %s;" % s["fontSize"])
            lines.append("  line-height: %s;" % s["lineHeight"])
            lines.append("  font-weight: %s;" % s["fontWeight"])
            lines.append("  letter-spacing: %s;" % s.get("letterSpacing", "0em"))
            if s.get("fontStyle", "normal") != "normal":
                lines.append("  font-style: %s;" % s["fontStyle"])
            lines.append("}")
    fmt = {"woff2": "woff2", "woff": "woff", "ttf": "truetype", "otf": "opentype"}
    for f in doc["type"]["fonts"]:
        ext = f["file"].rsplit(".", 1)[-1].lower()
        lines.append("@font-face {")
        lines.append('  font-family: "%s";' % f["family"])
        lines.append('  src: url("../../project/%s") format("%s");' % (f["file"], fmt[ext]))
        lines.append("  font-weight: %s;" % f["weight"])
        lines.append("  font-style: %s;" % f.get("style", "normal"))
        lines.append("  font-display: swap;")
        lines.append("}")
    return "\n".join(lines) + "\n"


open(os.path.join(out, "tokens.css"), "w").write(css_tokens())

# blob id -> local file
blobs = {}
index_path = os.path.join(proj, "design-system.json")
if os.path.exists(index_path):
    idx = json.load(open(index_path))
    for gname, g in idx.get("assetGroups", {}).items():
        for rec in g.get("files", {}).values():
            blobs[rec["blob"]] = "assets/%s/%s" % (gname, rec["name"])


def localise(text):
    def sub(m):
        if m.group(1) not in blobs:
            print("  ! unknown blob id", m.group(1))
            return m.group(0)
        return "../../project/" + blobs[m.group(1)]
    return re.sub(r"/_blob/([0-9a-f]{32})", sub, text)


first_theme = doc["color"]["themes"][0]["id"]
bundle_js = localise(open(os.path.join(proj, "components", "bundle.js")).read())
open(os.path.join(out, "bundle.local.js"), "w").write(bundle_js)

# The Design System page adds html{overflow:hidden!important} to every preview frame (read from
# the type's app.js, 2026-11-18): a preview never scrolls and never shows a scrollbar, so its
# width stays the frame's width even when the marker height is too small. Same here, or a
# short frame would be measured 15px narrower than the page shows it.
PRELOAD = """<style>html { overflow: hidden !important; }</style>
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="../../project/components/bundle.css">
<script src="lib/react.production.min.js"></script>
<script src="lib/react-dom.production.min.js"></script>
<script src="bundle.local.js"></script>
<script>
(function () {
  var t = new URLSearchParams(location.search).get('theme') || '%s';
  document.documentElement.setAttribute('data-theme', t);
  window.addEventListener('error', function (e) { document.title = 'ERROR ' + e.message; console.error(e.message); });
  // report to the harness index: the height the content needs, and anything that runs past the right edge
  window.addEventListener('load', function () {
    setTimeout(function () {
      var over = [], cw = document.documentElement.clientWidth;
      document.querySelectorAll('body *').forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.right > cw + 0.5)) return;
        for (var a = el.parentElement; a; a = a.parentElement) {
          if (getComputedStyle(a).overflowX !== 'visible') return;
        }
        over.push(String(el.className || el.tagName) + ' ' + Math.round(r.right));
      });
      parent.postMessage({ card: location.pathname.split('/').pop().replace('.html', ''), width: cw,
        need: Math.ceil(document.body.getBoundingClientRect().height), over: over.slice(0, 5),
        error: document.title.indexOf('ERROR') === 0 ? document.title : '' }, '*');
    }, 1500);
  });
})();
</script>
""" % first_theme

cards = []
comp_dir = os.path.join(proj, "components")
for name in sorted(os.listdir(comp_dir)):
    p = os.path.join(comp_dir, name, "preview.html")
    if not os.path.isfile(p):
        continue
    src = open(p).read()
    first_line = src.split("\n", 1)[0]
    m = re.search(r"@dsCard\b(.*?)-->", first_line)
    if not m:
        print("  ! %s: line 1 is not a @dsCard marker" % name)
    attrs = m.group(1) if m else ""
    hm = re.search(r"height=(\d+)", attrs)
    wm = re.search(r"width=(\d+)", attrs)
    gm = re.search(r'group="([^"]*)"', attrs)
    height = int(hm.group(1)) if hm else 120
    body = localise(src)
    if "<head>" in body:
        body = body.replace("<head>", "<head>\n" + PRELOAD, 1)
    else:
        body = PRELOAD + body
    # the marker must stay line 1 in the source; in the harness the doctype has to lead
    body = re.sub(r"^<!--.*?-->\n", "", body, count=1)
    open(os.path.join(out, name + ".html"), "w").write(body)
    # the page clamps a marker width to 240..4000; the cover is laid out 960px wide
    pinned = min(4000, max(240, int(wm.group(1)))) if wm else 960 if name == "Cover" else None
    cards.append((gm.group(1) if gm else "", name, height, pinned))

order = {"": 0, "Brand": 1, "Paper": 2, "Desk": 3}
cards.sort(key=lambda c: (order.get(c[0], 2), c[0]))
PAGE = """<!doctype html>
<meta charset="utf-8">
<title>harness</title>
<style>
body { margin: 24px; font: 13px/1.4 sans-serif; background: #d8d8d8; }
h2 { font-size: 13px; margin: 20px 0 6px; }
small { font-weight: normal; color: #555; }
iframe { display: block; border: 0; background: #fff; }
</style>
%s
<pre id="measure"></pre>
<script>
var q = location.search;
document.querySelectorAll('iframe').forEach(function (f) { f.src = f.getAttribute('data-src') + q; });
// one line per preview: MEASURE <card> width=<px> marker=<px> need=<px> [OVER ...] [ERROR ...]
window.addEventListener('message', function (e) {
  var d = e.data, f = document.querySelector('iframe[data-src="' + d.card + '.html"]');
  var marker = f ? parseInt(f.style.height, 10) : 0;
  document.getElementById('measure').textContent += 'MEASURE ' + d.card + ' width=' + d.width + ' marker=' + marker + ' need=' + d.need
    + (d.need !== marker ? ' DIFF' : '') + (d.over.length ? ' OVER ' + d.over.join(' | ') : '') + (d.error ? ' ' + d.error : '') + '\\n';
});
</script>
"""
for fname, width in (("index.html", 1100), ("narrow.html", 576)):
    rows = []
    for group, name, height, pinned in cards:
        if pinned:
            # a pinned preview (and the cover): laid out at its own width, the whole picture scaled down
            if width < pinned - 2:
                k = width / float(pinned)
                rows.append('<h2>%s%s <small>%d x %dpx, scaled to %dpx wide</small></h2><div style="width:%dpx;height:%dpx;overflow:hidden">'
                            '<iframe data-src="%s.html" style="width:%dpx;height:%dpx;transform:scale(%.4f);transform-origin:0 0"></iframe></div>'
                            % (group + " / " if group else "", name, pinned, height, width, width, round(height * k), name, pinned, height, k))
                continue
            w = pinned
        else:
            w = width
        rows.append('<h2>%s%s <small>%dpx</small></h2><iframe data-src="%s.html" style="width:%dpx;height:%dpx"></iframe>'
                    % (group + " / " if group else "", name, height, name, w, height))
    open(os.path.join(out, fname), "w").write(PAGE % "\n".join(rows))
print("harness: %d previews, %d blob ids mapped -> %s" % (len(cards), len(blobs), out))
