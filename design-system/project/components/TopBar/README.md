The bar at the top of the desk: wordmark, test money, positions, wallet.

## You provide

- `money`: test USDC in the wallet, as printed ("$46.20"). The bar adds the words "test USDC".
- `positions`: the link text ("2 open"), with `positionsHref` or `onPositions`.
- `wallet`: the shortened address ("AHL..cy") with `onWallet`. Without it the bar shows a Connect button and `onConnect`.

## Rules

- v1 runs on test money. The word "test" stays beside the amount at every width.
- Under 480px of its own width the bar becomes two rows: wordmark and wallet, then money and positions.
- The bar is desk, with a `desk-line` rule under it. It is never paper.
