The slip after signing: the same paper, printed. The receipt is the position.

## Anatomy, top to bottom

1. Head: the wordmark and when it was opened at the left; at the right the word Open, or the `Stamp` once it has settled.
2. The sentence as signed, without blanks: "I think BTC will be above $62,000 on Fri, Dec 4. I put $10."
3. The big line. `open`: the marked figure and "if right". `won`: "Won $35.37" in `won`. `lost`: "Lost $7" in `lost`. `void`: "Refunded $12".
4. Line items: what was put in, the fee, what was reserved, when and on which price it settles. After settlement, the price it settled on with its source and time.
5. On a lost receipt, the LEAN it minted, with a plus sign, the way a shop receipt shows points.
6. The signature of the transaction, in full.

## You provide

- `state`, `side`, `strike`, `date`, `stake`, and `figure` for `open` and `won`.
- `opened`, `items` (see `LineItems`), `signature` and `signatureLabel`.
- `lean` and `leanNote` on a lost receipt.
- `feed` on the one receipt that was just signed: it feeds out once, 420 ms, transform only; under reduced motion it fades in.

## Rules

- Every figure on a receipt is one the chain or the quote returned. Each settled price names its source and time.
- Won and lost colours never stand alone: the big line says Won or Lost, the stamp says PAID or LOST.
- Say "reserved the moment you sign". Never "guaranteed", never "safe".
