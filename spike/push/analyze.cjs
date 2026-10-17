const fs=require("fs");
const q=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(p*a.length))]};
const fmt=x=>x.toFixed(1);
for(const net of ["devnet","mainnet"]){
  const all=fs.readFileSync(`${net}.jsonl`,"utf8").trim().split("\n").map(JSON.parse);
  const errs=all.filter(x=>x.error||x.missing).length;
  for(const shard of (net==="devnet"?[0,1,2]:[0])){
    const l=all.filter(x=>x.shard===shard&&!x.error&&!x.missing);
    const ages=l.map(x=>x.age);
    console.log(`\n${net} shard ${shard}: samples ${l.length}, errors ${errs}, span ${fmt(l[l.length-1].wall-l[0].wall)}s`);
    console.log(` age s: min ${fmt(Math.min(...ages))} p50 ${fmt(q(ages,.5))} p90 ${fmt(q(ages,.9))} max ${fmt(Math.max(...ages))}`);
    if(shard!==0) continue;
    const sl=l.map(x=>x.slotLag); console.log(` slot lag (ctx slot - posted slot): p50 ${q(sl,.5)} p90 ${q(sl,.9)} max ${Math.max(...sl)}`);
    const ups=[];let lp;for(const x of l){if(x.pt!==lp){ups.push(x);lp=x.pt}}
    const gapsT=[],gapsP=[],gapsBp=[];
    for(let i=1;i<ups.length;i++){gapsT.push(ups[i].pt-ups[i-1].pt);const d=ups[i].price-ups[i-1].price;gapsP.push(Math.abs(d));gapsBp.push(Math.abs(d)/ups[i-1].price*1e4);}
    console.log(` distinct publish_times observed ${ups.length} (first is the state at start); consecutive gaps (s) ${JSON.stringify(gapsT)}`);
    console.log(` |price change| between consecutive updates USD ${JSON.stringify(gapsP.map(fmt))} bp ${JSON.stringify(gapsBp.map(fmt))}`);
    console.log(` ppt (prev_publish_time) of each update minus previous pt: ${JSON.stringify(ups.slice(1).map((u,i)=>u.ppt-ups[i].pt))}`);
    const dev=l.filter(x=>x.dev!=null).map(x=>x.dev), bp=l.filter(x=>x.dev!=null).map(x=>Math.abs(x.dev)/x.hermes*1e4);
    console.log(` vs Coinbase spot (same instant): dev USD min ${fmt(Math.min(...dev))} max ${fmt(Math.max(...dev))} mean ${fmt(dev.reduce((a,b)=>a+b)/dev.length)}; |dev| bp p50 ${fmt(q(bp,.5))} p90 ${fmt(q(bp,.9))} max ${fmt(Math.max(...bp))}`);
    console.log(` conf USD: min ${fmt(Math.min(...l.map(x=>x.conf)))} max ${fmt(Math.max(...l.map(x=>x.conf)))}; account lamports ${l[0].lamports}, len ${l[0].len}, verification full ${l.every(x=>x.full)}`);
    // age buckets vs |dev|
    const b=[[0,60],[60,180],[180,400]];for(const [lo,hi] of b){const s=l.filter(x=>x.dev!=null&&x.age>=lo&&x.age<hi);if(s.length)console.log(`  age ${lo}-${hi}s: n ${s.length} mean |dev| ${fmt(s.reduce((a,x)=>a+Math.abs(x.dev),0)/s.length)} USD, max ${fmt(Math.max(...s.map(x=>Math.abs(x.dev))))}`)}
  }
}
