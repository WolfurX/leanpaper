import { Hono } from 'hono';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram } from '@solana/web3.js';
import { buildSmile, type Row } from '../src/smile';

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
