The price line with the strike and the two zones up to settlement.

## You provide

- `points`: `{ t, close }`, oldest first. `strike` as a number on the same scale, `strikeLabel` as printed.
- `end`: the settlement time. The zones fill the span from the last close to it.
- `side`, `paysLabel` ("Pays $33.56") and `loseLabel` ("Lose $10").
- `startLabel` and `endLabel` under the plot, `label` as the accessible name, `source` as a `SourceLine` that says when the last close was.

## Rules

- The zone that pays is hatched in `canary`, the other is dotted in `desk-edge`. Both carry their label in words; the zones are never told apart by colour alone.
- The strike is the dashed `canary` line. The price is the solid `slip` line.
- The chart is read-only and does not animate.
- The source line names the feed and the time of its last close, never the time it was fetched.
