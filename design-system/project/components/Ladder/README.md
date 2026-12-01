The strike ladder on the desk: strike, chance, pays.

## You provide

- `rows`: `{ strike, chance, pays }` as printed (`$62,000`, `27.5%`, `3.36x`), in strike order.
- `selected`: the strike of the chosen row. `onSelect(strike, row)`.
- `caption`: the side and date the ladder is for ("BTC above, Fri, Dec 4").
- `source`: a `SourceLine` naming where the chance came from and its age.

## Rules

- The selected row is a `canary` fill with `ink` text in weight 700 (15.02:1). There is one selected row.
- The ladder sits on the desk, not on paper: it is the house's price list, not the user's.
- The column is called Chance, the multiple Pays. Not odds, not price.
