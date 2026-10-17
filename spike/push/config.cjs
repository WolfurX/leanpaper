const {Connection,PublicKey}=require("@solana/web3.js");
const {pythSolanaReceiverIdl,getConfigPda,DEFAULT_RECEIVER_PROGRAM_ID}=require("@pythnetwork/pyth-solana-receiver");
const anchor=require("@coral-xyz/anchor");
(async()=>{
  const KEY=process.env.K;
  for (const [n,u] of [["devnet","https://devnet.helius-rpc.com/?api-key="+KEY],["mainnet","https://mainnet.helius-rpc.com/?api-key="+KEY]]){
    const c=new Connection(u,"confirmed");
    const pda=getConfigPda(DEFAULT_RECEIVER_PROGRAM_ID);
    const a=await c.getAccountInfo(pda);
    const coder=new anchor.BorshAccountsCoder(pythSolanaReceiverIdl);
    const cfg=coder.decode("Config",a.data);
    console.log(n,"config",pda.toBase58(),"single_update_fee_lamports",cfg.singleUpdateFeeInLamports.toString(),"minSigs",cfg.minimumSignatures,"sources",cfg.validDataSources.length);
    const tre=await c.getBalance(PublicKey.findProgramAddressSync([Buffer.from("treasury"),Buffer.from([0])],DEFAULT_RECEIVER_PROGRAM_ID)[0]);
    console.log(n,"treasury0 balance",tre);
    console.log(n,"rent 134B",await c.getMinimumBalanceForRentExemption(134));
  }
})();
