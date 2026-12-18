// A spend guard in front of the API (SPEC 6.3): every KV operation and RPC read happens inside a request, and Workers
// KV is not covered by Cloudflare's Workers spending limit, so a visitor that sends far more requests than any page
// does is refused before the route runs. Counts live in isolate memory, cost nothing and are per isolate: a loose
// filter against one noisy client, not a strict global limit (that is the account's spending limit).

/** Requests one client may make per minute in one isolate. The app's pages poll a handful of routes every 30 to 60 s. */
export const PER_MINUTE = 120;
const WINDOW_MS = 60_000;
const MAX_CLIENTS = 5_000;

const seen = new Map<string, { start: number; n: number }>();

const HEXTET = /^[0-9a-f]{1,4}$/i;
const QUAD = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * What one client is counted as. An IPv4 address is its own key. An IPv6 address is its /64, because a device owns
 * its whole /64 and can take a fresh address in it for every connection, so a count per address is no count. An
 * address that ends in a dotted quad (IPv4-mapped and the like) is that quad, and a shape this does not know is its
 * own key. Total: it never throws.
 */
export function clientKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const addr = ip.split("%")[0];
  const last = addr.slice(addr.lastIndexOf(":") + 1);
  const quad = QUAD.exec(last);
  if (quad !== null && quad.slice(1).some((o) => Number(o) > 255)) return ip;
  // the quad stands for two hextets
  const text = quad === null ? addr : `${addr.slice(0, addr.length - last.length)}0:0`;
  const halves = text.split("::");
  if (halves.length > 2) return ip;
  const side = (h: string): string[] => (h === "" ? [] : h.split(":"));
  const left = side(halves[0]);
  const right = halves.length === 2 ? side(halves[1]) : [];
  if (halves.length === 1 ? left.length !== 8 : left.length + right.length > 7) return ip;
  const groups = halves.length === 1 ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (!groups.every((g) => HEXTET.test(g))) return ip;
  return quad !== null ? last : groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

/**
 * True when the client is still inside its allowance; counts this request. Every request moves the client's entry to
 * the end of the map, so the first entry is the least recently seen one and is the one dropped when the table is full.
 */
export function admit(client: string, now = Date.now()): boolean {
  const row = seen.get(client);
  seen.delete(client);
  if (row === undefined || now - row.start >= WINDOW_MS) {
    if (row === undefined && seen.size >= MAX_CLIENTS) seen.delete(seen.keys().next().value!);
    seen.set(client, { start: now, n: 1 });
    return true;
  }
  row.n += 1;
  seen.set(client, row);
  return row.n <= PER_MINUTE;
}

/** Test hook. */
export function resetGuard(): void {
  seen.clear();
}
