The paper surface: `slip` ground, `ink` text, square corners, a serrated top and bottom edge.

## You provide

- `children`: what is printed on it. Inside a slip every component reads the paper colours by itself: `ink` text, `slip-muted` labels, `slip-edge` borders, `won` and `lost`.
- `as`: the element to render (default `div`).

## Rules

- Paper carries only what is the user's: the sentence they are about to sign, a receipt, a position in a list. Prices, ladders, charts and the top bar stay on the desk.
- The serrated edge is a CSS mask on `.lp-slip`, pitch `tooth`. It is the only implementation: do not redraw it, and do not round, shadow or border a slip.
- A slip is at most `slip-max` wide. On a wide desk it keeps that width.
- `canary` on paper is a highlighter behind ink text, nothing else.
