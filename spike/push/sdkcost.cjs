// Build (never send) the SDK's postPriceUpdates transactions from a synthetic accumulator update of realistic size,
// then count txs, signers, message bytes, base fee and rent. Synthetic VAA signatures are zeros: structure only.
const {Connection,Keypair}=require("@solana/web3.js");
const {PythSolanaReceiver}=require("@pythnetwork/pyth-solana-receiver");
const fs=require("fs");
const kp=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + "/projects/leanpaper/spike/keys/push.json","utf8"))));
const wallet={publicKey:kp.publicKey,signTransaction:async t=>t,signAllTransactions:async t=>t,payer:kp};
function u16(n){const b=Buffer.alloc(2);b.writeUInt16BE(n);return b}
function u32(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function u64(n){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(n));return b}
function build(nSigs,nFeeds){
  const root=Buffer.alloc(20,7);
  const payload=Buffer.concat([Buffer.from("AUWV"),Buffer.from([0]),u64(1),u32(32),root]);
  const body=Buffer.concat([u32(1792215000),u32(0),u16(26),Buffer.alloc(32,1),u64(5),Buffer.from([1]),payload]);
  let sigs=[];for(let i=0;i<nSigs;i++)sigs.push(Buffer.concat([Buffer.from([i]),Buffer.alloc(65,i+1)]));
  const vaa=Buffer.concat([Buffer.from([1]),u32(5),Buffer.from([nSigs]),...sigs,body]);
  // price feed message: type 0, feed_id32, price i64, conf u64, expo i32, pt i64, ppt i64, ema i64, ema conf u64
  const msg=Buffer.concat([Buffer.from([0]),Buffer.from("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43","hex"),u64(8149000000000),u64(8000000000),Buffer.from([0xff,0xff,0xff,0xf8]),u64(1792215000),u64(1792214999),u64(8149000000000),u64(8000000000)]);
  const proof=Buffer.concat([Buffer.from([10]),...Array.from({length:10},(_, i)=>Buffer.alloc(20,i))]);
  const upd=Buffer.concat([u16(msg.length),msg,proof]);
  const acc=Buffer.concat([Buffer.from("PNAU"),Buffer.from([1,0]),Buffer.from([0]),Buffer.from([0]),u16(vaa.length),vaa,Buffer.from([nFeeds]),...Array(nFeeds).fill(upd)]);
  return acc.toString("base64");
}
(async()=>{
  const conn=new Connection(`https://devnet.helius-rpc.com/?api-key=${process.env.K}`,"confirmed");
  const psr=new PythSolanaReceiver({connection:conn,wallet});
  for (const [label,nSigs,closeAcc] of [["13 sigs, closeUpdateAccounts=true",13,true],["13 sigs, closeUpdateAccounts=false",13,false]]){
    const b=psr.newTransactionBuilder({closeUpdateAccounts:closeAcc});
    await b.addPostPriceUpdates([build(nSigs,1)]);
    await b.addPriceConsumerInstructions(async()=>[]);
    const txs=await b.buildVersionedTransactions({computeUnitPriceMicroLamports:0,tightComputeBudget:true});
    let fee=0; console.log("==",label,"txs",txs.length);
    for(const {tx,signers} of txs){
      const n=1+signers.length; fee+=5000*n;
      const m=tx.message; const ixs=m.compiledInstructions.length;
      const keys=m.staticAccountKeys;
      const sys=m.compiledInstructions.filter(i=>keys[i.programIdIndex].toBase58()==="11111111111111111111111111111111"&&i.data[0]===0).map(i=>({lamports:Buffer.from(i.data).readBigUInt64LE(4).toString(),space:Buffer.from(i.data).readBigUInt64LE(12).toString()}));
      console.log(" tx bytes",tx.serialize().length,"signers",n,"ixs",ixs,"base fee",5000*n,"createAccount",JSON.stringify(sys));
    }
    console.log(" total base fee lamports",fee);
  }
  // atomic path
  const b2=psr.newTransactionBuilder({closeUpdateAccounts:true});
  try{ await b2.addPostPartiallyVerifiedPriceUpdates([build(5,1)]);
    const txs=await b2.buildVersionedTransactions({computeUnitPriceMicroLamports:0,tightComputeBudget:true});
    console.log("== partially verified (5 sigs) txs",txs.length);
    for(const {tx,signers} of txs)console.log(" tx bytes",tx.serialize().length,"signers",1+signers.length);
  }catch(e){console.log("partial path err",String(e).slice(0,200))}
  console.log("rent 134B (RPC):",await conn.getMinimumBalanceForRentExemption(134));
})();
