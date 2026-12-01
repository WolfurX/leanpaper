The button: primary canary on the desk, quiet on the desk, ink on paper.

## You provide

- `children`: the label. A verb first, then the outcome: "Sign and put in $10", "Get 100 test USDC", "Claim $35.37".
- `variant`: `primary` (default), `quiet` or `ink`. `size`: `md` (48px) or `sm` (36px). `block` to fill the width.
- `href` to make it a link. `disabled`, `type`, `onClick` as on any button.

## Shape

- `primary`: `canary` fill, `ink` label (15.02:1). Under a fine pointer the fill is `canary-hover` (12.58:1).
- `quiet`: `desk-edge` border (4.17:1 on desk), `slip` label. Under a fine pointer the ground is `desk-raised`.
- `ink`: `ink` fill, `slip` label (18.32:1), for a button printed on a slip. Under a fine pointer `ink-hover` (13.16:1).
- Disabled: `desk-raised` fill with a `desk-muted` label (5.58:1); on paper a `slip-edge` outline with a `slip-muted` label (5.84:1). The label says why ("Waiting for a fresh price").
- Keyboard focus: a 2px ring, `canary` on the desk, `ink` on paper.

## Rules

- One primary button per screen, on the desk under the slip. Never a canary button on paper.
- Radius is `radius`, 4px. No shadow, no icon, no capitals.
- Hover changes colour only. Nothing moves.
