import { HermesClient } from "@pythnetwork/hermes-client";
import { readFileSync } from "node:fs";
const tok = readFileSync(process.env.HOME + "/.config/pyth/api_key","utf8").trim();
const ID = "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
for (const [name, opts] of [["noheader", {}], ["bearer", {headers:{Authorization:`Bearer ${tok}`}}]]) {
  const h = new HermesClient("https://hermes.pyth.network", opts);
  try { const r = await h.getPriceUpdatesAtTimestamp(1792137600, [ID], {encoding:"base64", parsed:true}); console.log(name, "OK", JSON.stringify(r.parsed?.[0]?.price)); }
  catch (e) { console.log(name, "ERR", String(e.message||e).split(tok).join("[REDACTED]").slice(0,300)); }
  await new Promise(r=>setTimeout(r,3000));
}
