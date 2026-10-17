// An in-memory stand-in for the KV namespace; it records every put's options so a test can check the TTL.
export type Put = { key: string; value: string; expirationTtl?: number };

export function memoryKv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const puts: Put[] = [];
  const kv = {
    async get(key: string, type?: string) {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(key: string, value: string, opts?: { expirationTtl?: number; metadata?: unknown }) {
      store.set(key, value);
      puts.push({ key, value, expirationTtl: opts?.expirationTtl });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list({ prefix = "" }: { prefix?: string } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
  return { kv: kv as unknown as KVNamespace, store, puts };
}
