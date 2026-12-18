import { Connection } from "@solana/web3.js";
import { readFileSync } from "node:fs";
const key = readFileSync(process.env.HOME + "/.config/helius/api_key","utf8").trim();
const url = `https://devnet.helius-rpc.com/?api-key=${key}`;
const c = new Connection(url, "confirmed");
const rows = [];
for (let i = 0; i < 20; i++) {
  const t0 = Date.now();
  const slot = await c.getSlot("confirmed");
  const bt = await c.getBlockTime(slot);
  const t1 = Date.now();
  rows.push({ i, slot, blockTime: bt, local_ms: Math.round((t0+t1)/2), rtt: t1-t0, drift_s: (Math.round((t0+t1)/2)/1000 - bt) });
  if (i < 19) await new Promise(r => setTimeout(r, 6000));
}
const d = rows.map(r => r.drift_s).sort((a,b)=>a-b);
const q = p => d[Math.min(d.length-1, Math.floor(p*(d.length-1)+0.5))];
console.log(JSON.stringify({n:d.length,min:d[0],p25:q(.25),median:q(.5),p75:q(.75),max:d[d.length-1],mean:+(d.reduce((a,b)=>a+b,0)/d.length).toFixed(3)}));
console.log(rows.map(r=>`${r.i} slot=${r.slot} bt=${r.blockTime} drift=${r.drift_s.toFixed(2)}s rtt=${r.rtt}ms`).join("\n"));
