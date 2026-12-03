// One caller at a time per key in this isolate, for the work that requests share: the send admission, the lazy curve
// post, the tape read.
//
// A request never awaits a promise another request made. The Workers runtime drops a promise's settlement once the
// request that created it has ended (a visitor who closes the tab mid-load ends it), so a promise kept in isolate
// memory and awaited by later requests held every one of them for the isolate's life: on 2026-12-03 one abandoned
// page load left /api/market?expiry= answering 500 for its date. Here the turn is a mark each waiter polls on its own
// timer, and a mark older than `maxMs` belongs to a request that ended and is taken over.
//
// A holder that is alive but slower than `maxMs` is taken over too and still runs to its end. `f` is handed `mine`,
// which says whether the turn is still its own: work that must not land beside a newer holder's (the send counters)
// checks it before it counts its result. Waiters are not served in the order they came.
const held = new Map<string, { at: number; maxMs: number }>();
const POLL_MS = 20;
const SWEEP_AT = 1_000;

export async function inTurn<T>(key: string, maxMs: number, f: (mine: () => boolean) => Promise<T>): Promise<T> {
  for (let h = held.get(key); h !== undefined && Date.now() - h.at < maxMs; h = held.get(key)) {
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  // marks of requests that ended on a key nobody asked for again
  if (held.size > SWEEP_AT) for (const [k, h] of held) if (Date.now() - h.at >= h.maxMs) held.delete(k);
  const mark = { at: Date.now(), maxMs };
  held.set(key, mark);
  try {
    return await f(() => held.get(key) === mark);
  } finally {
    if (held.get(key) === mark) held.delete(key);
  }
}
