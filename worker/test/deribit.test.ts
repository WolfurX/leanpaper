// The Deribit read: what the Worker sends and what it says when Deribit refuses it. The 403 is the status the live
// Worker logged on 2026-12-18 ("Error: Deribit 403" on /api/history); its body was not recorded, so nothing here
// depends on the body's content beyond it being carried into the message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { history1W } from "../src/lib/deribit.ts";

function stubFetch(status: number, body: string, headers: Record<string, string> = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(body, { status, headers });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

test("a refused read names the status, the mitigation header and the start of the body", async () => {
  const f = stubFetch(403, '<!DOCTYPE html>\n<html><head>\n  <title>Attention Required</title></head><body><span class="cf-error-code">1020</span>', {
    "cf-mitigated": "challenge",
  });
  try {
    await assert.rejects(history1W(Date.parse("2026-12-18T14:00:00Z")), (e: Error) => {
      assert.match(e.message, /^Deribit 403 /);
      assert.match(e.message, /challenge/);
      assert.match(e.message, /Attention Required, code 1020$/);
      assert.doesNotMatch(e.message, /DOCTYPE/);
      return true;
    });
  } finally {
    f.restore();
  }
});

test("every read identifies itself and asks for JSON", async () => {
  const f = stubFetch(403, "");
  try {
    await assert.rejects(history1W(Date.parse("2026-12-18T14:00:00Z")), /^Error: Deribit 403$/);
    const h = new Headers(f.calls[0].init?.headers);
    assert.ok((h.get("user-agent") ?? "").startsWith("leanpaper"));
    assert.equal(h.get("accept"), "application/json");
  } finally {
    f.restore();
  }
});
