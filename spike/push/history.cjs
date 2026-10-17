const {Connection,PublicKey}=require("@solana/web3.js");
const {getPriceFeedAccountForProgram}=require("@pythnetwork/pyth-solana-receiver");
const PUSH=new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const BTC="e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const [net,mins]=[process.argv[2],+process.argv[3]];
const q=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(p*a.length))]};
(async()=>{
  const c=new Connection(`https://${net}.helius-rpc.com/?api-key=${process.env.K}`,"confirmed");
  const feed=getPriceFeedAccountForProgram(0,BTC,PUSH);
  const now=Math.floor(Date.now()/1000), lo=now-mins*60; let before; const cand=[];
  for(let p=0;p<40;p++){const s=await c.getSignaturesForAddress(feed,{limit:1000,before}); if(!s.length)break; before=s[s.length-1].signature; for(const x of s) if(x.blockTime>=lo&&!x.err) cand.push(x); if(s[s.length-1].blockTime<lo)break;}
  console.log(net,"sigs referencing feed in last",mins,"min:",cand.length);
  const pushes=[];
  for(let i=0;i<cand.length;i+=25){
    const ts=await Promise.all(cand.slice(i,i+25).map(x=>c.getTransaction(x.signature,{maxSupportedTransactionVersion:1,commitment:"confirmed"}).catch(()=>null)));
    ts.forEach((t,j)=>{if(!t)return;const m=t.transaction.message;const k=m.staticAccountKeys||m.accountKeys;
      const ix=m.compiledInstructions.filter(i=>k[i.programIdIndex].equals(PUSH)); if(!ix.length)return;
      pushes.push({t:cand[i+j].blockTime,slot:cand[i+j].slot,payer:k[0].toBase58(),fee:t.meta.fee,cu:t.meta.computeUnitsConsumed,nsig:t.transaction.signatures.length,nix:ix.length});});
  }
  pushes.sort((a,b)=>a.t-b.t);
  console.log("txs with push-oracle ix touching BTC feed:",pushes.length);
  const byPayer={};pushes.forEach(p=>{(byPayer[p.payer]??=[]).push(p)});
  for(const [p,v] of Object.entries(byPayer)){const g=[];for(let i=1;i<v.length;i++)g.push(v[i].t-v[i-1].t);console.log(" payer",p.slice(0,8),"n",v.length,"fee set",[...new Set(v.map(x=>x.fee))].join("/"),"gaps p50",g.length?q(g,.5):"-","p90",g.length?q(g,.9):"-","max",g.length?Math.max(...g):"-");}
  const g=[];for(let i=1;i<pushes.length;i++)g.push(pushes[i].t-pushes[i-1].t);
  if(g.length)console.log("all payers combined gaps s: p50",q(g,.5),"p90",q(g,.9),"max",Math.max(...g),"min",Math.min(...g));
  console.log("times",pushes.map(p=>new Date(p.t*1000).toISOString().slice(11,19)+"/"+p.payer.slice(0,4)).join(" "));
})();
