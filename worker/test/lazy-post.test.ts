// The lazy post when the options feed is refused: Deribit has answered Worker reads with 403 before (ledger, 2026-12-05),
// and the post must then skip with a reason, never throw into /api/market?expiry= or /api/build.
import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import idl from "../src/idl/leanpaper.json" with { type: "json" };
import { pushAccountOf } from "../src/lib/program.ts";
import type { Env } from "../src/lib/program.ts";
import { lazyPost } from "../src/routes/market.ts";

// Account data is the Anchor discriminator from the IDL file followed by zeros: every field decodes, and the zero
// status of an Expiry is Open and its zero curve_ts is a curve older than any threshold.
const account = (name: string, size = 4096) => {
  const disc = idl.accounts.find((a) => a.name === name)!.discriminator;
  const b = Buffer.alloc(size);
  Buffer.from(disc).copy(b);
  return b;
};
const info = (data: Buffer) => ({ data, executable: false, lamports: 1, owner: Keypair.generate().publicKey, rentEpoch: 0 });
// A PriceUpdateV2 with verification tag Full at byte 40.
const push = () => {
  const b = Buffer.alloc(134);
  b[40] = 1;
  return b;
};

const conn = {
  getAccountInfo: async () => info(account("Expiry")),
  getMultipleAccountsInfoAndContext: async () => ({
    context: { slot: 1 },
    value: [info(account("Config")), info(account("Pool")), info(account("Market")), info(push())],
  }),
} as unknown as Connection;
const env = { LAZY_POST_PAUSED: "0" } as Env;

let fetched: string[];
beforeEach(() => {
  fetched = [];
  mock.method(console, "warn", () => {});
  mock.method(globalThis, "fetch", async (url: string | URL) => {
    fetched.push(String(url));
    return new Response("<title>Attention Required</title>", { status: 403 });
  });
});
afterEach(() => mock.restoreAll());

test("a refused options feed makes the lazy post skip with a reason instead of throwing", async () => {
  const out = await lazyPost(env, conn, pushAccountOf());
  assert.deepEqual(out, { skipped: "options feed unavailable" });
  assert.ok(fetched.length > 0, "the feed was asked");
  assert.ok(fetched.every((u) => u.includes("deribit")), "only the options feed was asked");
});
