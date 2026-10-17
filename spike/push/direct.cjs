const {Connection,PublicKey}=require("@solana/web3.js");
const RECV=new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const CFG=PublicKey.findProgramAddressSync([Buffer.from("config")],RECV)[0];
(async()=>{
  const c=new Connection(`https://${process.argv[2]}.helius-rpc.com/?api-key=${process.env.K}`,"confirmed");
  const s=(await c.getSignaturesForAddress(CFG,{limit:300})).filter(x=>!x.err);
  console.log("sigs",s.length,"span s",s[0].blockTime-s[s.length-1].blockTime);
  const seen={};
  const ts=[];for(let i=0;i<s.length;i+=25){ts.push(...await Promise.all(s.slice(i,i+25).map(x=>c.getTransaction(x.signature,{maxSupportedTransactionVersion:1,commitment:"confirmed"}).catch(()=>null))));}
  for(let j=0;j<s.length;j++){ const x=s[j], t=ts[j]; if(!t)continue;
    const m=t.transaction.message; const keys=m.staticAccountKeys||m.accountKeys;
    const progs=m.compiledInstructions.map(i=>keys[i.programIdIndex].toBase58().slice(0,6));
    const logs=t.meta.logMessages.filter(l=>/Program log: Instruction:/.test(l)).map(l=>l.replace("Program log: Instruction: ",""));
    const key=progs.join(",")+"|"+[...new Set(logs)].join(",");
    (seen[key]??=[]).push({sig:x.signature.slice(0,12),fee:t.meta.fee,cu:t.meta.computeUnitsConsumed,nsig:t.transaction.signatures.length,payer:keys[0].toBase58().slice(0,8),delta:t.meta.postBalances[0]-t.meta.preBalances[0]});
  }
  for(const [k,v] of Object.entries(seen)) console.log(v.length,"x",k,"\n   ex",JSON.stringify(v.slice(0,3)));
})();
