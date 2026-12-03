// One caller at a time per key in this isolate, for the work that requests share: the send admission, the lazy curve
// post, the tape read.
//
// A request never awaits a promise another request made. The Workers runtime drops a promise's settlement once the
// request that created it has ended (a visitor who closes the tab mid-load ends it), so a promise kept in isolate
// memory and awaited by later requests held every one of them for the isolate's life: on 2026-12-03 one abandoned
// page load left /api/market?expiry= answering 500 for its date. Here the turn is a mark each waiter polls on its own
// timer, and a mark older than `maxMs` belongs to a request that ended and is taken over.
const held = new Map<string, { at: number }>();
const POLL_MS = 20;

export async function inTurn<T>(key: string, maxMs: number, f: () => Promise<T>): Promise<T> {
  for (let h = held.get(key); h !== undefined && Date.now() - h.at < maxMs; h = held.get(key)) {
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  const mine = { at: Date.now() };
  held.set(key, mine);
  try {
    return await f();
  } finally {
    if (held.get(key) === mine) held.delete(key);
  }
}
