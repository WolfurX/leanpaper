#!/usr/bin/env node
// Exports the forward log as JSONL (SPEC 6.6), one {key, metadata, value} per KV key, through the Cloudflare KV REST API.
// usage: /home/rizki/wiki/bin/cf personal node scripts/forward-log.mjs [prefix ...]   (default: fit: post: print: day:)
// cf injects CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN; neither is ever printed.
import { readFileSync } from "node:fs";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token) {
  console.error("run this through /home/rizki/wiki/bin/cf personal node scripts/forward-log.mjs");
  process.exit(1);
}
const namespace = /^id = "(\w+)"/m.exec(readFileSync(new URL("../worker/wrangler.toml", import.meta.url), "utf8"))[1];
const base = `https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}`;
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

async function call(path, init) {
  const res = await fetch(`${base}${path}`, { headers, ...init });
  const body = await res.json();
  if (!body.success) throw new Error(`KV ${path.split("?")[0]} failed: ${JSON.stringify(body.errors)}`);
  return body;
}

const prefixes = process.argv.length > 2 ? process.argv.slice(2) : ["fit:", "post:", "print:", "day:"];
for (const prefix of prefixes) {
  let cursor = "";
  do {
    const page = await call(`/keys?prefix=${encodeURIComponent(prefix)}&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    const names = page.result.map((k) => k.name);
    for (let i = 0; i < names.length; i += 100) {
      const batch = await call("/bulk/get", { method: "POST", body: JSON.stringify({ keys: names.slice(i, i + 100), withMetadata: true }) });
      for (const key of names.slice(i, i + 100)) {
        const entry = batch.result.values[key];
        if (entry === null || entry === undefined) continue;
        let value = entry.value;
        try {
          value = JSON.parse(value);
        } catch {}
        console.log(JSON.stringify({ key, metadata: entry.metadata ?? null, value }));
      }
    }
    cursor = page.result_info?.cursor ?? "";
  } while (cursor);
}
