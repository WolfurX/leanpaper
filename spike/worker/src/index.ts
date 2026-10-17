import { Hono } from 'hono';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram } from '@solana/web3.js';
import { buildSmile, type Row } from './smile';

type Env = { LOG: KVNamespace; HELIUS_API_KEY: string; WORKER_KEY: string; PYTH_API_KEY?: string };
const app = new Hono<{ Bindings: Env }>();
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const rpc = (e: Env) => `https://devnet.helius-rpc.com/?api-key=${e.HELIUS_API_KEY}`;
const payer = (e: Env) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(e.WORKER_KEY)));

app.get('/', (c) => c.text('leanpaper-spike: /smile /sim /pyth /cron-log'));

app.get('/smile', async (c) => {
  const t0 = performance.now();
  const r = await fetch('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option');
  const t1 = performance.now();
  const j = (await r.json()) as { result: Row[] };
  const t2 = performance.now();
  const loops = Math.max(1, +(c.req.query('loops') || 1));
  let out: ReturnType<typeof buildSmile> = [];
  for (let i = 0; i < loops; i++) out = buildSmile(j.result, Date.now());
  const t3 = performance.now();
  return c.json({ nRows: j.result.length, fetchMs: t1 - t0, parseMs: t2 - t1, fitMs: t3 - t2, totalMs: t3 - t0, loops, bodyBytes: undefined, expiries: out });
});

app.get('/sim', async (c) => {
  const t0 = performance.now();
  const kp = payer(c.env); const conn = new Connection(rpc(c.env), 'confirmed');
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const t1 = performance.now();
  const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight });
  tx.add(new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }], data: new TextEncoder().encode(`leanpaper-spike ${new Date().toISOString()}`) as any }));
  tx.sign(kp);
  const t2 = performance.now();
  const sim = await conn.simulateTransaction(tx);
  const t3 = performance.now();
  let sig: string | null = null, sendErr: string | null = null;
  if (!sim.value.err && c.req.query('send') !== '0') {
    try { sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true }); } catch (e: any) { sendErr = String(e?.message || e).slice(0, 300); }
  }
  const t4 = performance.now();
  return c.json({ payer: kp.publicKey.toBase58(), simErr: sim.value.err, simUnits: sim.value.unitsConsumed, simLogs: sim.value.logs?.slice(0, 4), signature: sig, sendErr, ms: { blockhash: t1 - t0, buildSign: t2 - t1, simulate: t3 - t2, send: t4 - t3, total: t4 - t0 } });
});

// Pyth receiver SDK: builds the post-price-update tx, does not send.
app.get('/pyth', async (c) => {
  const t0 = performance.now();
  const { PythSolanaReceiver } = await import('@pythnetwork/pyth-solana-receiver');
  const kp = payer(c.env); const conn = new Connection(rpc(c.env), 'confirmed');
  const wallet: any = { publicKey: kp.publicKey, signTransaction: async (t: any) => { t.partialSign ? t.partialSign(kp) : t.sign([kp]); return t; }, signAllTransactions: async (ts: any[]) => ts.map((t) => { t.partialSign ? t.partialSign(kp) : t.sign([kp]); return t; }) };
  const recv = new PythSolanaReceiver({ connection: conn, wallet });
  const t1 = performance.now();
  const id = 'e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43';
  let source = 'hermes', status = 0, updates: string[] = [];
  if (c.env.PYTH_API_KEY) {
    const r = await fetch(`https://pyth.dourolabs.app/hermes/v2/updates/price/latest?ids%5B%5D=${id}&encoding=base64`, { headers: { Authorization: `Bearer ${c.env.PYTH_API_KEY}` } });
    status = r.status;
    if (r.ok) updates = ((await r.json()) as any).binary.data;
    else source = `hermes-failed:${(await r.text()).slice(0, 120)}`;
  }
  if (!updates.length) { source += ' -> synthetic'; updates = [syntheticAccumulator(id)]; }
  const t2 = performance.now();
  const b = recv.newTransactionBuilder({ closeUpdateAccounts: false });
  let err: string | null = null, nTx = 0, sizes: number[] = [], nIx: number[] = [];
  try {
    await b.addPostPriceUpdates(updates);
    const txs = await b.buildVersionedTransactions({ computeUnitPriceMicroLamports: 1000 });
    nTx = txs.length; sizes = txs.map((t) => t.tx.serialize().length); nIx = txs.map((t) => t.tx.message.compiledInstructions.length);
  } catch (e: any) { err = String(e?.stack || e).slice(0, 600); }
  const t3 = performance.now();
  return c.json({ source, hermesStatus: status, err, nTx, sizes, nIx, ms: { load: t1 - t0, fetch: t2 - t1, build: t3 - t2 } });
});

function syntheticAccumulator(idHex: string) {
  // Structure only: PNAU magic, version 1.0, trailing 0, type 0, fake 1-guardian VAA, 1 update. Not verifiable on chain.
  const u8 = (n: number) => [n & 255];
  const u16 = (n: number) => [(n >> 8) & 255, n & 255];
  const vaa = new Uint8Array(1 + 4 + 1 + 66 + 51 + 100); vaa[0] = 1; // version, guardian set 0, 1 sig
  const msg = new Uint8Array(1 + 32 + 8 + 8 + 4 + 4 + 8 + 8 + 8 + 8); msg[0] = 0; // price feed message
  for (let i = 0; i < 32; i++) msg[1 + i] = parseInt(idHex.substr(i * 2, 2), 16);
  const proof = [0, ...new Array(0)];
  const bytes = [0x50, 0x4e, 0x41, 0x55, 1, 0, ...u8(0), ...u8(0), ...u16(vaa.length), ...vaa, ...u8(1), ...u16(msg.length), ...msg, ...u8(0)];
  void proof;
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s);
}

app.get('/cron-log', async (c) => {
  const l = await c.env.LOG.list({ prefix: 'cron:', limit: 1000 });
  const keys = l.keys.map((k) => k.name).sort().slice(-5);
  const vals = await Promise.all(keys.map(async (k) => JSON.parse((await c.env.LOG.get(k)) || 'null')));
  return c.json({ total: l.keys.length, last5: vals });
});

export default {
  fetch: app.fetch,
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    const ts = new Date(ev.scheduledTime).toISOString();
    let ok = true, note = '';
    try { const r = await fetch('https://www.deribit.com/api/v2/public/get_index_price?index_name=btc_usd'); ok = r.ok; note = `status ${r.status}`; } catch (e: any) { ok = false; note = String(e).slice(0, 100); }
    await env.LOG.put(`cron:${ts}`, JSON.stringify({ ts, firedAt: new Date().toISOString(), ok, note }), { expirationTtl: 86400 });
  },
};
