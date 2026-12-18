#!/usr/bin/env python3
"""WCAG 2 contrast for the lean paper design system.

  contrast.py table <tokens.json> <pairs.json>   print the ratio of every pair in every theme; exit 1 on a miss
  contrast.py ratio <fg> <bg>                    one ratio, hex values

pairs.json: [{"fg": "<token or #hex>", "bg": "<token or #hex>", "min": 4.5, "note": "..."}]
"forbid": true marks a pair the system forbids: the row documents the miss and fails only if
the pair passes. "min": 0 marks a decorative pair with no floor (a divider), printed for the record.
Ratios are judged and printed rounded down to two decimals, so a quoted ratio never claims
more than was measured. Adapted from an earlier design system's tools/contrast.py. Standard library only.
"""
import json
import sys


def parse(hexv):
    h = hexv.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(rgb):
    def ch(v):
        v = v / 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    la, lb = lum(parse(a)), lum(parse(b))
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def resolve(tokens, name, theme, first, depth=0):
    if name.startswith("#"):
        return name
    if depth > 16:
        raise SystemExit("alias chain too deep at " + name)
    for t in tokens:
        if t["name"] == name:
            v = t["value"]
            if isinstance(v, dict):
                v = v.get(theme, v.get(first))
            if v.startswith("{") and v.endswith("}"):
                return resolve(tokens, v[1:-1], theme, first, depth + 1)
            if not v.startswith("#"):
                raise SystemExit("token %s is not a hex colour: %s" % (name, v))
            return v
    raise SystemExit("no such token: " + name)


def rows(tokens_path, pairs_path):
    """Yield (theme, pair, fg hex, bg hex, ratio rounded down, ok)."""
    doc = json.load(open(tokens_path))
    themes = [t["id"] for t in doc["color"]["themes"]]
    tokens = doc["color"]["tokens"]
    for th in themes:
        for p in json.load(open(pairs_path)):
            if "themes" in p and th not in p["themes"]:
                continue
            fg = resolve(tokens, p["fg"], th, themes[0])
            bg = resolve(tokens, p["bg"], th, themes[0])
            shown = int(ratio(fg, bg) * 100) / 100.0
            ok = shown < p["min"] if p.get("forbid") else shown >= p["min"]
            yield th, p, fg.upper(), bg.upper(), shown, ok


def table(tokens_path, pairs_path):
    bad = 0
    print("| theme | colour | on | values | ratio | floor | result | use |")
    print("|---|---|---|---|---|---|---|---|")
    for th, p, fg, bg, shown, ok in rows(tokens_path, pairs_path):
        if p.get("forbid"):
            verdict, need = ("forbidden" if ok else "WRONG: passes"), "under %g" % p["min"]
        elif p["min"] == 0:
            verdict, need = "no floor", "none"
        else:
            verdict, need = ("pass" if ok else "FAIL"), "%g" % p["min"]
        bad += 0 if ok else 1
        print("| %s | %s | %s | %s on %s | %.2f | %s | %s | %s |" % (th, p["fg"], p["bg"], fg, bg, shown, need, verdict, p.get("note", "")))
    print()
    print("%d failing pair(s)" % bad)
    return 1 if bad else 0


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "table":
        sys.exit(table(a[1], a[2]))
    elif a and a[0] == "ratio":
        print("%.3f" % ratio(a[1], a[2]))
    else:
        print(__doc__)
        sys.exit(2)
