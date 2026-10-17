const {getPriceFeedAccountForProgram}=require("@pythnetwork/pyth-solana-receiver");
const {PublicKey}=require("@solana/web3.js");
const PUSH=new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const BTC="e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
for (const s of [0,1,2]) console.log("shard",s,getPriceFeedAccountForProgram(s,BTC,PUSH).toBase58());
