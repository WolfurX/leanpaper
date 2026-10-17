const {Connection,PublicKey}=require("@solana/web3.js");
const {getPriceFeedAccountForProgram}=require("@pythnetwork/pyth-solana-receiver");
const PUSH=new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const BTC="e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const net=process.argv[2], N=+process.argv[3]||12;
(async()=>{
  const c=new Connection(`https://${net}.helius-rpc.com/?api-key=${process.env.K}`,"confirmed");
  const feed=getPriceFeedAccountForProgram(0,BTC,PUSH);
  const sigs=await c.getSignaturesForAddress(feed,{limit:200});
  console.log(net,"sigs returned",sigs.length,"newest",new Date(sigs[0].blockTime*1000).toISOString(),"oldest",new Date(sigs[sigs.length-1].blockTime*1000).toISOString());
  const ok=sigs.filter(s=>!s.err);
  console.log("ok",ok.length,"failed",sigs.length-ok.length, "errs",[...new Set(sigs.filter(s=>s.err).map(s=>JSON.stringify(s.err)))].slice(0,3));
  const ts=ok.map(s=>s.blockTime).sort((a,b)=>b-a); const gaps=[]; for(let i=0;i<ts.length-1;i++)gaps.push(ts[i]-ts[i+1]);
  gaps.sort((a,b)=>a-b); const q=p=>gaps[Math.min(gaps.length-1,Math.floor(p*gaps.length))];
  console.log("gaps between successful txs (s) n",gaps.length,"p50",q(.5),"p90",q(.9),"max",gaps[gaps.length-1],"min",gaps[0]);
  for(const s of ok.slice(0,N)){
    const t=await c.getTransaction(s.signature,{maxSupportedTransactionVersion:1,commitment:"confirmed"});
    if(!t)continue;
    const m=t.transaction.message; const keys=m.staticAccountKeys||m.accountKeys;
    const payer=keys[0].toBase58();
    const progs=m.compiledInstructions.map(i=>keys[i.programIdIndex].toBase58().slice(0,6));
    const payerDelta=t.meta.postBalances[0]-t.meta.preBalances[0];
    console.log(JSON.stringify({sig:s.signature.slice(0,10),t:new Date(s.blockTime*1000).toISOString().slice(11,19),fee:t.meta.fee,cu:t.meta.computeUnitsConsumed,nsig:t.transaction.signatures.length,payer:payer.slice(0,8),payerDelta,progs}));
  }
})();
