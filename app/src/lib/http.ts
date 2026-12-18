// One GET of JSON, with nothing of Vite in it so `node --test` can load it (lib/api.ts adds the host and the fixture).

/** What a refused read throws: the answer's HTTP status, with the body's fields (the Worker's `error`) when it was a JSON object. */
export type Refused = { status: number; error?: string };

/** The body of a JSON answer. An answer that is not ok, or not JSON, throws a `Refused`; a failed connection throws what `fetch` threw. */
export async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    throw { status: r.status };
  }
  if (r.ok) return body as T;
  const fields = typeof body === "object" && body !== null && !Array.isArray(body) ? body : {};
  throw { ...fields, status: r.status };
}

/** The HTTP status a failed read carries, if it got as far as an answer. */
export const statusOf = (e: unknown): number | null =>
  typeof e === "object" && e !== null && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : null;
