import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { getJson, statusOf } from "../src/lib/http.ts";

// The answers are the live Worker's own, recorded with curl on 2026-12-19: a well-formed key that names no position
// gets 404 {"error":"no such position"}, a malformed one 400 {"error":"id is not a public key"}. The 502 page is what
// a gateway in front of the Worker sends: HTML, not JSON.
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
const answer = (body: string, status: number, type: string) => {
  globalThis.fetch = async () => new Response(body, { status, headers: { "content-type": type } });
};
const thrown = async (url: string): Promise<unknown> => {
  try {
    await getJson(url);
  } catch (e) {
    return e;
  }
  assert.fail("the read did not throw");
};

test("a 404 with a JSON body throws its status and the body's error", async () => {
  answer('{"error":"no such position"}', 404, "application/json");
  assert.deepEqual(await thrown("/api/position/x"), { error: "no such position", status: 404 });
});

test("a 400 with a JSON body throws its status and the body's error", async () => {
  answer('{"error":"id is not a public key"}', 400, "application/json");
  assert.deepEqual(await thrown("/api/position/x"), { error: "id is not a public key", status: 400 });
});

test("a 502 with an HTML body throws its status", async () => {
  answer("<html><body>502 Bad Gateway</body></html>", 502, "text/html");
  assert.deepEqual(await thrown("/api/market"), { status: 502 });
});

test("a body's own status field never stands in for the answer's", async () => {
  answer('{"error":"Too many requests. Try again in a minute.","status":200}', 429, "application/json");
  assert.deepEqual(await thrown("/api/quote"), { error: "Too many requests. Try again in a minute.", status: 429 });
});

test("an answer that is fine comes back as its body", async () => {
  answer('{"ticks":[1,2],"close":[3,4],"source":"Deribit"}', 200, "application/json");
  assert.deepEqual(await getJson("/api/history"), { ticks: [1, 2], close: [3, 4], source: "Deribit" });
});

test("a failed connection throws what fetch threw", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const e = await thrown("/api/market");
  assert.ok(e instanceof TypeError);
  assert.equal((e as { status?: number }).status, undefined);
});

test("the status is read off what a read threw, and is null where there was no answer", () => {
  assert.equal(statusOf({ error: "no such position", status: 404 }), 404);
  assert.equal(statusOf({ status: 502 }), 502);
  assert.equal(statusOf(new TypeError("Failed to fetch")), null);
  assert.equal(statusOf({ error: "not a number", status: "404" }), null);
  assert.equal(statusOf(null), null);
});
