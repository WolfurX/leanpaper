// A spend guard in front of the API (SPEC 6.3): every KV operation and RPC read happens inside a request, and Workers
// KV is not covered by Cloudflare's Workers spending limit, so a visitor that sends far more requests than any page
// does is refused before the route runs. Counts live in isolate memory, cost nothing and are per isolate: a loose
// filter against one noisy client, not a strict global limit (that is the account's spending limit).

/** Requests one client may make per minute in one isolate. The app's pages poll a handful of routes every 30 to 60 s. */
export const PER_MINUTE = 120;
const WINDOW_MS = 60_000;
const MAX_CLIENTS = 5_000;

const seen = new Map<string, { start: number; n: number }>();

/** True when the client is still inside its allowance; counts this request. */
export function admit(client: string, now = Date.now()): boolean {
  const row = seen.get(client);
  if (row === undefined || now - row.start >= WINDOW_MS) {
    if (seen.size >= MAX_CLIENTS) seen.clear();
    seen.set(client, { start: now, n: 1 });
    return true;
  }
  row.n += 1;
  return row.n <= PER_MINUTE;
}

/** Test hook. */
export function resetGuard(): void {
  seen.clear();
}
