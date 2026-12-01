#!/usr/bin/env python3
"""Write project/components/<Comp>/preview.html for every component but the cover.

  write-previews.py <design-system-dir>

One place for the sample content, so the same scenario is on every card: BTC $59,707, above
$62,000 on Fri, Dec 4, $10 gets $33.56 (ladder.md, house.md, btc-hourly.json under
~/.cache/rook-tmp/lp-landing/). Settled receipts cannot use that date, which has not settled:
they take the app's own fixture (app/fixtures/live.json: Fri, Oct 23, BTC printed $84,512.33).
An existing marker's height is kept; set-heights.py rewrites it after measuring.
"""
import json
import os
import re
import sys

unit = os.path.abspath(sys.argv[1])
comp = os.path.join(unit, "project", "components")
closes = json.load(open(os.path.expanduser("~/.cache/rook-tmp/lp-landing/btc-hourly.json")))
POINTS = json.dumps([[c["t"], c["close"]] for c in closes], separators=(",", ":"))

HEAD = """<!-- @dsCard group="%(group)s" width=720 height=%(height)d -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>%(name)s</title>
<style>
.demo { display: grid; gap: var(--space-6); padding: var(--space-6); }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-6); align-items: start; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6); }
.stack { display: grid; gap: var(--space-2); justify-items: start; }
.note { margin: 0; color: var(--desk-muted); }
%(css)s</style>
</head>
<body>
<div id="root"></div>
<script>
var LP = window.LeanPaper, h = React.createElement;
%(js)s
</script>
</body>
</html>
"""

# the one scenario
SCEN = """var S = { side: 'above', strike: '$62,000', date: 'Fri, Dec 4', amount: '$10', gets: '$33.56' };
var QUOTE = [
  { label: 'Chance', value: '27.5% options market', note: 'priced at 29.4%' },
  { label: 'Pays', value: '3.36x' },
  { label: 'Fee', value: '2% of the profit, $0.48' }
];
"""

CARDS = {}

CARDS["BrandMark"] = ("Brand", ".paper { display: flex; align-items: center; gap: var(--space-6); }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo' },
  h('div', { className: 'row' },
    h(LP.BrandMark, { size: 56 }),
    h(LP.BrandMark, null),
    h(LP.BrandMark, { size: 24 })),
  h('div', { className: 'row' },
    h(LP.BrandMark, { size: 48, wordmark: false }),
    h(LP.BrandMark, { size: 32, mark: false })),
  h(LP.Slip, { className: 'paper' },
    h(LP.BrandMark, null),
    h(LP.BrandMark, { size: 24, mark: false }))));
""")

CARDS["Slip"] = ("Paper", ".narrow { max-width: 236px; }\n.slip-p { margin: 0; }\n.slip-l { margin: 0 0 var(--space-2); color: var(--slip-muted); }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(LP.Slip, null,
    h('p', { className: 'slip-l label' }, 'Paper'),
    h('p', { className: 'slip-p text' }, 'Paper carries what is yours: the sentence you sign, the receipt it becomes, each position in your list.')),
  h(LP.Slip, { className: 'narrow' },
    h('p', { className: 'slip-l label' }, 'Edge'),
    h('p', { className: 'slip-p text' }, 'Square corners. A serrated edge, top and bottom. No shadow.'))));
""")

CARDS["Sentence"] = ("Paper", ".form { display: grid; gap: var(--space-4); max-width: var(--slip-max); }\n.form .lp-slip { display: grid; gap: var(--space-5); }\n.cols { grid-template-columns: minmax(0, 1fr) 264px; }\n", SCEN + """
function Form(p) {
  return h('div', { className: 'form' },
    h(LP.Slip, null,
      h(LP.Sentence, { side: S.side, strike: S.strike, date: S.date, amount: S.amount, gets: p.pending ? '$00.00' : S.gets, pending: p.pending }),
      p.pending ? null : h(LP.LineItems, { items: QUOTE })),
    h(LP.SourceLine, { value: 'BTC $59,707', source: 'Pyth', age: '12 s ago' }),
    p.pending
      ? h(LP.Button, { block: true, disabled: true }, 'Loading prices')
      : h(LP.Button, { block: true }, 'Sign and put in $10'));
}
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(Form, null),
  h(Form, { pending: true })));
""")

CARDS["Receipt"] = ("Paper", "", SCEN + """
var NOTE = 'Staked LEAN earns half of every fee the house collects, paid in USDC at each settlement.';
var PRINT = { label: 'BTC was', value: '$84,512.33', note: 'Pyth, published 08:03:41 UTC' };
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(LP.Receipt, { state: 'open', feed: true, side: S.side, strike: S.strike, date: S.date, stake: '$10', figure: '$33.56',
    opened: 'Opened Nov 28, 06:18 UTC',
    items: [
      { label: 'Put in', value: '$10.00' },
      { label: 'Pays', value: '3.36x' },
      { label: 'Fee', value: '2% of the profit, $0.48' },
      { label: 'Reserved', value: '$33.56', note: 'and the $0.48 fee, the moment you signed' },
      { label: 'Settles', value: 'Fri, Dec 4, 08:00 UTC', note: 'one Pyth price, payout by about 08:20 UTC' }
    ],
    signature: '3dsZ1p6vFsws1f2mcEij58ZXqhdiTy9azxY631NtXwubTwr1VzTHodrVhi5kLWQppV1HkhpsBQWxuKT5WP7iUD4Z' }),
  h(LP.Receipt, { state: 'won', side: 'above', strike: '$84,000', date: 'Fri, Oct 23', stake: '$10', figure: '$35.37',
    items: [
      { label: 'Put in', value: '$10.00' },
      { label: 'Fee', value: '2% of the profit, $0.52' },
      PRINT,
      { label: 'Paid', value: '$35.37', note: 'sent to your wallet' }
    ],
    signatureLabel: 'Payout signature',
    signature: 'JKdgGDtHRBrA4VdQnBby4eue8CFmmpk5Q3yf4j9qWKmrKRPZcCNWSNbnxdXgUYhHB5ke14TAfpwfUWPyjmSDVjwg' }),
  h(LP.Receipt, { state: 'lost', side: 'above', strike: '$85,000', date: 'Fri, Oct 23', stake: '$7',
    items: [
      { label: 'Put in', value: '$7.00' },
      PRINT
    ],
    lean: '110', leanNote: NOTE,
    signatureLabel: 'Claim signature',
    signature: 'B8xP2qCJxLtzN66Y7PEuD9LvNzNbFzVB5jwBo7etuuDVcY5JR8hadDB8cYW2hrKgvnCXvdPnRjHLxsRZ9AGFmyEq' }),
  h(LP.Receipt, { state: 'void', side: 'below', strike: '$81,000', date: 'Thu, Oct 22', stake: '$12',
    items: [
      { label: 'Put in', value: '$12.00' },
      { label: 'Refunded', value: '$12.00', note: 'No valid price for this date, so every position on it got its stake back.' }
    ],
    signatureLabel: 'Refund signature',
    signature: '4kEUxQiFXyQ9nAnPX1n8eQ9X9NY5Y15UFJgY5N9rDJinDihEo83o2ovbvTecyjMVJ7r8eHJ2d18cLUqEqaQEbvhG' })));
""")

CARDS["Stamp"] = ("Paper", ".paper { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); max-width: none; }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo' },
  h(LP.Slip, { className: 'paper' },
    h(LP.Stamp, { kind: 'paid' }),
    h(LP.Stamp, { kind: 'lost' }),
    h(LP.Stamp, { kind: 'void' }),
    h(LP.Stamp, { kind: 'paid', size: 'sm' }),
    h(LP.Stamp, { kind: 'lost', size: 'sm' }),
    h(LP.Stamp, { kind: 'void', size: 'sm' }))));
""")

CARDS["LineItems"] = ("Paper", "", SCEN + """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(LP.Slip, null,
    h(LP.LineItems, { items: [
      { label: 'Put in', value: '$10.00' },
      { label: 'Pays', value: '3.36x' },
      { label: 'Fee', value: '2% of the profit, $0.48' },
      { label: 'Reserved', value: '$33.56', note: 'and the $0.48 fee, the moment you signed' },
      { label: 'Settles', value: 'Fri, Dec 4, 08:00 UTC', note: 'one Pyth price, payout by about 08:20 UTC' }
    ] })),
  h(LP.LineItems, { items: QUOTE })));
""")

CARDS["PositionStub"] = ("Paper", ".cols { grid-template-columns: minmax(0, 1fr) 264px; }\n.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }\n", """
var ROWS = [
  { state: 'open', side: 'above', strike: '$62,000', date: 'Fri, Dec 4, 08:00 UTC', stake: '$10', figure: '$33.56' },
  { state: 'open', side: 'below', strike: '$58,000', date: 'Fri, Dec 4, 08:00 UTC', stake: '$40', figure: '$129.24' },
  { state: 'won', side: 'above', strike: '$84,000', date: 'Fri, Oct 23', stake: '$10', figure: '$35.37' },
  { state: 'lost', side: 'above', strike: '$85,000', date: 'Fri, Oct 23', stake: '$7', figure: '$0', lean: '110' },
  { state: 'void', side: 'below', strike: '$81,000', date: 'Thu, Oct 22', stake: '$12', figure: '$12.00' }
];
function List(p) {
  return h('ul', { className: 'list' }, p.rows.map(function (r, i) {
    return h('li', { key: i }, h(LP.PositionStub, Object.assign({ href: '#' }, r)));
  }));
}
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(List, { rows: ROWS }),
  h(List, { rows: [ROWS[0], ROWS[3]] })));
""")

CARDS["Button"] = ("Desk", ".paper { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6); max-width: none; }\n.wide { max-width: var(--slip-max); }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo' },
  h('div', { className: 'row' },
    h(LP.Button, null, 'Sign and put in $10'),
    h(LP.Button, { variant: 'quiet' }, 'Get 100 test USDC'),
    h(LP.Button, { variant: 'quiet', size: 'sm' }, 'Connect')),
  h('div', { className: 'row' },
    h(LP.Button, { disabled: true }, 'Waiting for a fresh price'),
    h(LP.Button, { variant: 'quiet', disabled: true }, 'Get 100 test USDC')),
  h('div', { className: 'wide' },
    h(LP.Button, { block: true }, 'Sign and put in $10')),
  h(LP.Slip, { className: 'paper' },
    h(LP.Button, { variant: 'ink' }, 'Claim $35.37'),
    h(LP.Button, { variant: 'ink', disabled: true }, 'Claim 110 LEAN'))));
""")

CARDS["Field"] = ("Desk", "", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h('div', { className: 'demo', style: { padding: 0 } },
    h(LP.Field, { label: 'Amount', defaultValue: '10', hint: 'You have $46.20 test USDC.' }),
    h(LP.Field, { label: 'Amount', defaultValue: '300', error: 'Max $278.62 for this one right now.' })),
  h(LP.Slip, null,
    h(LP.Field, { label: 'Amount', defaultValue: '10', hint: 'Minimum $1.' }))));
""")

CARDS["Ladder"] = ("Desk", ".cols { grid-template-columns: minmax(0, 1fr) 264px; }\n", """
var ROWS = [
  { strike: '$60,500', chance: '44.2%', pays: '2.12x' },
  { strike: '$61,000', chance: '38.1%', pays: '2.45x' },
  { strike: '$61,500', chance: '32.3%', pays: '2.87x' },
  { strike: '$62,000', chance: '27.5%', pays: '3.36x' },
  { strike: '$62,500', chance: '23.1%', pays: '3.97x' },
  { strike: '$63,000', chance: '18.5%', pays: '4.90x' },
  { strike: '$63,500', chance: '14.7%', pays: '6.09x' }
];
function Demo(p) {
  var s = React.useState('$62,000');
  return h(LP.Ladder, { rows: p.rows, selected: s[0], onSelect: s[1], caption: 'BTC above, Fri, Dec 4',
    source: h(LP.SourceLine, { source: 'Chance from the options market', age: '12 s ago' }) });
}
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h(Demo, { rows: ROWS }),
  h(Demo, { rows: ROWS.slice(2, 5) })));
""")

CARDS["PriceChart"] = ("Desk", ".narrow { max-width: 300px; }\n", """
var POINTS = %s.map(function (p) { return { t: p[0], close: p[1] }; });
function Chart(p) {
  return h(LP.PriceChart, { points: POINTS, strike: 62000, strikeLabel: '$62,000', end: '2026-12-04T08:00Z', side: 'above',
    paysLabel: 'Pays $33.56', loseLabel: 'Lose $10', height: p.height,
    startLabel: 'Nov 25', endLabel: 'Fri, Dec 4, 08:00 UTC',
    label: 'BTC hourly closes from Nov 25 to Nov 28 with the strike at $62,000 and the zones to Fri, Dec 4',
    source: h(LP.SourceLine, { source: 'Deribit BTC-PERPETUAL', age: 'hourly closes to Nov 28, 07:00 UTC' }) });
}
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo' },
  h(Chart, null),
  h('div', { className: 'narrow' }, h(Chart, { height: 160 }))));
""" % POINTS)

CARDS["SourceLine"] = ("Desk", ".paper { display: grid; gap: var(--space-2); }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo cols' },
  h('div', { className: 'stack' },
    h(LP.SourceLine, { value: 'BTC $59,707', source: 'Pyth', age: '12 s ago' }),
    h(LP.SourceLine, { value: 'Chance 27.5%', source: 'options market', age: '12 s ago' }),
    h(LP.SourceLine, { value: 'BTC $59,707', source: 'Pyth', age: '412 s old', stale: true })),
  h(LP.Slip, { className: 'paper' },
    h(LP.SourceLine, { value: 'BTC was $84,512.33', source: 'Pyth', age: 'published 08:03:41 UTC' }))));
""")

CARDS["TopBar"] = ("Desk", ".demo { padding: 0 0 var(--space-6); }\n.phone { width: 360px; margin: 0 var(--space-6); border: 1px solid var(--desk-line); }\n", """
ReactDOM.createRoot(document.getElementById('root')).render(h('div', { className: 'demo' },
  h(LP.TopBar, { money: '$46.20', positions: '2 open', positionsHref: '#', wallet: 'AHL..cy' }),
  h(LP.TopBar, null),
  h('div', { className: 'phone' },
    h(LP.TopBar, { money: '$46.20', positions: '2 open', positionsHref: '#', wallet: 'AHL..cy' }))));
""")

for name, (group, css, js) in CARDS.items():
    d = os.path.join(comp, name)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, "preview.html")
    height = 400
    if os.path.exists(p):
        m = re.search(r"height=(\d+)", open(p, encoding="utf-8").readline())
        if m:
            height = int(m.group(1))
    open(p, "w", encoding="utf-8").write(HEAD % {"group": group, "height": height, "name": name, "css": css, "js": js.strip()})
print("%d previews written" % len(CARDS))
