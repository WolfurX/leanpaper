The amount input: a label, a prefix, a right-aligned figure and one line under it.

## You provide

- `label` ("Amount"), and `value` with `onChange`, or `defaultValue`.
- `prefix`: the unit before the figure (default `$`, `null` for none).
- `hint`: one muted line. `error`: one line that replaces the hint and marks the field.
- Any other input attribute (`name`, `placeholder`, `disabled`).

## Rules

- The border is `desk-edge` on the desk (4.17:1) and `slip-edge` on paper (3.63:1). Radius `radius`.
- The figure is 16px so a phone does not zoom, and right-aligned like every amount.
- An error names the limit and its figure: "Max $278.62 for this one right now." It is coloured `lost` and also changes the words, never the colour alone.
