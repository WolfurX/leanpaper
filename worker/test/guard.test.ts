import { test } from "node:test";
import assert from "node:assert/strict";
import { PER_MINUTE, admit, clientKey, resetGuard } from "../src/lib/guard.ts";

test("a client is admitted up to the per-minute allowance and refused after it", () => {
  resetGuard();
  const t0 = 1_000_000;
  for (let n = 0; n < PER_MINUTE; n++) assert.equal(admit("a", t0 + n), true);
  assert.equal(admit("a", t0 + PER_MINUTE), false);
});

test("the allowance comes back after a minute, and clients are counted apart", () => {
  resetGuard();
  const t0 = 2_000_000;
  for (let n = 0; n <= PER_MINUTE; n++) admit("a", t0);
  assert.equal(admit("a", t0 + 1), false);
  assert.equal(admit("b", t0 + 1), true);
  assert.equal(admit("a", t0 + 60_000), true);
});

test("an IPv4 address, unknown and the empty string are their own key", () => {
  for (const x of ["203.0.113.9", "1.2.3.4", "unknown", ""]) assert.equal(clientKey(x), x);
});

test("addresses of one /64 share a key, compressed or not, in either case", () => {
  assert.equal(clientKey("2001:db8:1:2:a::1"), clientKey("2001:db8:1:2:b::9"));
  assert.equal(clientKey("2001:db8:1:2:a::1"), "2001:db8:1:2");
  assert.equal(clientKey("2001:0DB8:0001:0002:ffff:ffff:ffff:ffff"), "2001:db8:1:2");
  assert.notEqual(clientKey("2001:db8:1:2::1"), clientKey("2001:db8:1:3::1"));
});

test("a compressed address is expanded before it is cut", () => {
  assert.equal(clientKey("2001:db8::1"), "2001:db8:0:0");
  assert.equal(clientKey("::1"), "0:0:0:0");
  assert.equal(clientKey("::"), "0:0:0:0");
  assert.equal(clientKey("2001:db8:1:2::"), "2001:db8:1:2");
  assert.equal(clientKey("fe80::1%eth0"), "fe80:0:0:0");
});

test("an address that ends in a dotted quad keys on the quad", () => {
  assert.equal(clientKey("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(clientKey("::1.2.3.4"), "1.2.3.4");
  assert.equal(clientKey("64:ff9b::198.51.100.7"), "198.51.100.7");
  assert.equal(clientKey("::ffff:1.2.3.4"), clientKey("1.2.3.4"));
});

test("a shape clientKey does not know is its own key", () => {
  for (const x of ["1:2:3:4:5:6:7:8:9", "1::2::3", "2001:db8", "zzzz::1", "12345::1", "::ffff:1.2.3.256", "::ffff:1.2.3", ":1.2.3.4", "1:2:3:4:5:6:7::8", "abc:def"]) assert.equal(clientKey(x), x, x);
});

test("clientKey never throws, on 1,000 random strings", () => {
  let seed = 12345;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
  const alphabet = "0123456789abcdefABCDEFxyz:.%: /-\u0000\u00e9";
  for (let n = 0; n < 1_000; n++) {
    let s = "";
    for (let i = next() % 45; i > 0; i--) s += alphabet[next() % alphabet.length];
    assert.equal(typeof clientKey(s), "string", s);
  }
});

test("600 addresses of one /64 at one instant admit at most the allowance", () => {
  resetGuard();
  let admitted = 0;
  for (let n = 0; n < 600; n++) if (admit(clientKey(`2001:db8:1:2:${n.toString(16)}::${n.toString(16)}`), 3_000_000)) admitted++;
  assert.equal(admitted, PER_MINUTE);
});

test("5,000 other clients that arrive between a hot client's requests do not restart its count", () => {
  resetGuard();
  const t0 = 4_000_000;
  let hot = 0;
  let other = 0;
  // 130 requests from one client with a fresh client between every two, 6,500 clients in all: the table fills twice
  for (let n = 0; n < 130; n++) {
    if (admit("hot", t0 + n)) hot++;
    for (let k = 0; k < 50; k++) admit(`other-${other++}`, t0 + n);
  }
  assert.equal(hot, PER_MINUTE);
});

test("a client that sits idle while 5,000 new ones arrive is the oldest entry and is evicted, by design", () => {
  resetGuard();
  const t0 = 5_000_000;
  for (let n = 0; n < PER_MINUTE; n++) admit("idle", t0);
  assert.equal(admit("idle", t0), false);
  for (let n = 0; n < 5_000; n++) admit(`new-${n}`, t0);
  assert.equal(admit("idle", t0), true);
});

// The wiring in index.ts: every address of one /64 is one client in front of the routes.
test("the API guard counts the addresses of one /64 as one client", async () => {
  const { app } = await import("../src/index.ts");
  const { PROGRAM_ID } = await import("../src/lib/program.ts");
  resetGuard();
  const env = { PROGRAM_ID: PROGRAM_ID.toBase58(), APP_ORIGIN: "https://app.example" } as never;
  const seen: number[] = [];
  for (let n = 0; n < PER_MINUTE + 5; n++) {
    const res = await app.request("/api/none", { headers: { "cf-connecting-ip": `2001:db8:1:2:${n.toString(16)}::${n.toString(16)}` } }, env);
    seen.push(res.status);
  }
  assert.equal(seen.filter((s) => s === 429).length, 5);
  assert.equal(seen[PER_MINUTE - 1], 404);
  assert.equal(seen[PER_MINUTE], 429);
  const other = await app.request("/api/none", { headers: { "cf-connecting-ip": "2001:db8:1:3::1" } }, env);
  assert.equal(other.status, 404);
  resetGuard();
});
