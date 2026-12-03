// An in-memory stand-in for the KV namespace; it records every put's options so a test can check the TTL, counts the
// lists and reads, and lists each key with its expiration (unix seconds) as Workers KV does for a key with a TTL.
export type Put = { key: string; value: string; expirationTtl?: number };

export function memoryKv(initial: Record<string, string> = {}, expirations: Record<string, number> = {}) {
  const store = new Map(Object.entries(initial));
  const expiry = new Map(Object.entries(expirations));
  const puts: Put[] = [];
  const count = { lists: 0, gets: 0 };
  const kv = {
    async get(key: string, type?: string) {
      count.gets++;
      const v = store.get(key);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(key: string, value: string, opts?: { expirationTtl?: number; metadata?: unknown }) {
      store.set(key, value);
      if (opts?.expirationTtl !== undefined) expiry.set(key, Math.floor(Date.now() / 1000) + opts.expirationTtl);
      puts.push({ key, value, expirationTtl: opts?.expirationTtl });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list({ prefix = "" }: { prefix?: string } = {}) {
      count.lists++;
      const keys = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((name) => (expiry.has(name) ? { name, expiration: expiry.get(name) } : { name }));
      return { keys, list_complete: true };
    },
  };
  return { kv: kv as unknown as KVNamespace, store, puts, count };
}
