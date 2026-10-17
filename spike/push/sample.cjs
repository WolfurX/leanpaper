// usage: node sample.cjs <devnet|mainnet> <seconds> <outfile>   (reads only; RPC url from env RPC_URL)
const {Connection,PublicKey}=require("@solana/web3.js");
const {getPriceFeedAccountForProgram}=require("@pythnetwork/pyth-solana-receiver");
const fs=require("fs");
const [net,secs,out]=[process.argv[2],+process.argv[3],process.argv[4]];
const PUSH=new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const BTC="e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const shards=net==="devnet"?[0,1,2]:[0];
const keys=shards.map(s=>getPriceFeedAccountForProgram(s,BTC,PUSH));
const conn=new Connection(process.env.RPC_URL,"confirmed");
function parse(buf){
  let o=8+32; const tag=buf[o]; o+=1; if(tag===0) o+=1;
  const feed=buf.subarray(o,o+32).toString("hex"); o+=32;
  const price=buf.readBigInt64LE(o); o+=8;
  const conf=buf.readBigUInt64LE(o); o+=8;
  const expo=buf.readInt32LE(o); o+=4;
  const pt=Number(buf.readBigInt64LE(o)); o+=8;
  const ppt=Number(buf.readBigInt64LE(o)); o+=8;
  o+=16; // ema
  const postedSlot=Number(buf.readBigUInt64LE(o));
  return {full:tag===1,feed,price:Number(price)*10**expo,conf:Number(conf)*10**expo,expo,pt,ppt,postedSlot};
}
async function hermes(){
  try{const r=await fetch("https://api.exchange.coinbase.com/products/BTC-USD/ticker",{headers:{"user-agent":"leanpaper-spike"}});const j=await r.json();return {p:Number(j.price),pt:Date.parse(j.time)/1000};}catch(e){return {err:String(e)}}
}
(async()=>{
  const end=Date.now()+secs*1000; const f=fs.createWriteStream(out,{flags:"a"});
  while(Date.now()<end){
    const t0=Date.now();
    try{
      const [res,h]=await Promise.all([conn.getMultipleAccountsInfoAndContext(keys,"confirmed"),hermes()]);
      const wall=Date.now()/1000;
      res.value.forEach((a,i)=>{
        if(!a){f.write(JSON.stringify({net,shard:shards[i],wall,missing:true})+"\n");return;}
        const d=parse(a.data);
        f.write(JSON.stringify({net,shard:shards[i],wall,ctxSlot:res.context.slot,...d,age:wall-d.pt,slotLag:res.context.slot-d.postedSlot,hermes:h.p,hermesPt:h.pt,dev:h.p?d.price-h.p:null,lamports:a.lamports,len:a.data.length})+"\n");
      });
    }catch(e){f.write(JSON.stringify({net,wall:Date.now()/1000,error:String(e).slice(0,200)})+"\n");}
    const wait=15000-(Date.now()-t0); if(wait>0) await new Promise(r=>setTimeout(r,wait));
  }
  f.end();
})();
