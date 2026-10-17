const {Connection,PublicKey}=require("@solana/web3.js");
const {getPriceFeedAccountForProgram}=require("@pythnetwork/pyth-solana-receiver");
const PUSH=new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const BTC="e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const [net,lo,hi]=[process.argv[2],+process.argv[3],+process.argv[4]];
(async()=>{
  const c=new Connection(`https://${net}.helius-rpc.com/?api-key=${process.env.K}`,"confirmed");
  const feed=getPriceFeedAccountForProgram(0,BTC,PUSH);
  let before; const cand=[];
  for(let page=0;page<15;page++){
    const s=await c.getSignaturesForAddress(feed,{limit:1000,before});
    if(!s.length)break; before=s[s.length-1].signature;
    for(const x of s) if(x.blockTime>=lo&&x.blockTime<=hi&&!x.err) cand.push(x);
    if(s[s.length-1].blockTime<lo)break;
  }
  console.log("candidates in window",cand.length);
  for(const s of cand){
    const t=await c.getTransaction(s.signature,{maxSupportedTransactionVersion:1,commitment:"confirmed"});
    const m=t.transaction.message; const keys=m.staticAccountKeys||m.accountKeys;
    const progs=m.compiledInstructions.map(i=>keys[i.programIdIndex].toBase58().slice(0,6));
    if(!progs.includes("pythWS")) continue;
    const cb=t.meta.logMessages.filter(l=>/consumed|Instruction:/.test(l)).slice(0,12);
    console.log(JSON.stringify({sig:s.signature,slot:s.slot,t:new Date(s.blockTime*1000).toISOString().slice(11,19),fee:t.meta.fee,cu:t.meta.computeUnitsConsumed,nsig:t.transaction.signatures.length,payer:keys[0].toBase58(),payerDelta:t.meta.postBalances[0]-t.meta.preBalances[0],nkeys:keys.length,progs}));
    console.log(cb.join("\n"));
    const bd=t.meta.postBalances.map((p,i)=>[keys[i].toBase58().slice(0,6),p-t.meta.preBalances[i]]).filter(x=>x[1]!==0);
    console.log("balance deltas",JSON.stringify(bd));
  }
})();
