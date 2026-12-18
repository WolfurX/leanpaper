// The Worker entry: the Hono app (SPEC 6.1) and the scheduled handler with its three crons.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { day, spentToday } from "./lib/limits.ts";
import { admit, clientKey } from "./lib/guard.ts";
import { putFit, reply } from "./lib/log.ts";
import { STATUS_OPEN, assertProgramId, decodeExpiry, keypair, listAccounts, programFor, rpc } from "./lib/program.ts";
import type { Env } from "./lib/program.ts";
import { relayOnce, sourceRpc } from "./lib/relay.ts";
import { snapshot, useDeribitOrigin } from "./lib/deribit.ts";
import { build } from "./routes/build.ts";
import { crank, fiveMinutePasses, runPasses, selectPasses, writeDigest } from "./routes/crank.ts";
import type { Pass } from "./routes/crank.ts";
import { house } from "./routes/house.ts";
import { fitExpiry, loadCore, market } from "./routes/market.ts";
import type { App } from "./routes/market.ts";
import { positions } from "./routes/positions.ts";
import { send } from "./routes/send.ts";
import { tape } from "./routes/tape.ts";

export const app = new Hono<App>();
app.use("*", (c, next) => {
  assertProgramId(c.env);
  useDeribitOrigin(c.env.DERIBIT_ORIGIN, c.env.DERIBIT_ORIGIN_KEY);
  return next();
});
app.use("/api/*", (c, next) => cors({ origin: c.env.APP_ORIGIN })(c, next));
app.use("/api/*", async (c, next) => {
  const client = clientKey(c.req.header("cf-connecting-ip") ?? "unknown");
  if (!admit(client)) return reply({ error: "Too many requests. Try again in a minute." }, 429);
  await next();
});
for (const r of [market, build, send, crank, positions, house, tape]) app.route("/", r);
app.onError((err) => {
  console.error("onError", err);
  return reply({ error: "internal" }, 500);
});

/** The scheduled handler runs on CRANK_KEY, never takes crank:lock and never touches the visitor counters. */
async function scheduledSel(env: Env, conn: ReturnType<typeof rpc>, only?: Pass[]) {
  const sel = selectPasses({
    visitor: false,
    crankLamports: BigInt(await conn.getBalance(keypair(env.CRANK_KEY).publicKey)),
    reserve: BigInt(env.CRANK_RESERVE_LAMPORTS),
    spentToday: await spentToday(env.LOG, day(Date.now())),
    budget: BigInt(env.CRANK_SOL_BUDGET_LAMPORTS),
    recordPaused: env.CRANK_RECORD_PAUSED === "1",
    claimPaused: env.CRANK_CLAIM_PAUSED === "1",
  });
  return only === undefined ? sel : { ...sel, onKey: sel.onKey.filter((p) => only.includes(p)) };
}

async function fitOpenExpiries(env: Env, conn: ReturnType<typeof rpc>, minute: number): Promise<void> {
  const program = programFor(conn);
  const [core, all, snap] = await Promise.all([loadCore(conn), listAccounts(conn, program, "expiry", decodeExpiry), snapshot()]);
  for (const { account: e } of all) {
    if (e.status !== STATUS_OPEN) continue;
    await putFit(env.LOG, Number(e.ts), minute, fitExpiry(e, core.config, core.market, core.spot, snap).record);
  }
}

async function scheduled(event: ScheduledController, env: Env): Promise<void> {
  assertProgramId(env);
  useDeribitOrigin(env.DERIBIT_ORIGIN, env.DERIBIT_ORIGIN_KEY);
  const conn = rpc(env);
  const at = new Date(event.scheduledTime);
  const run = async (sel: Awaited<ReturnType<typeof scheduledSel>>) => {
    const res = await runPasses(env, conn, sel);
    console.log(JSON.stringify({ cron: event.cron, ran: res.ran.length, errors: res.errors }));
  };
  switch (event.cron) {
    case "* * * * *":
      // Devnet only: the print relay first, so the record pass of the same minute reads the print it just landed.
      if (env.CLUSTER === "devnet" && env.RELAY_PAUSED !== "1") {
        try {
          // 25 s at most, so a slow source or confirmation never carries the record pass of 08:14:33 past the window.
          const running = relayOnce(conn, sourceRpc(env.RELAY_SOURCE_RPC), keypair(env.CRANK_KEY), BigInt(env.CRANK_RESERVE_LAMPORTS));
          running.catch(() => {});
          const late = new Promise<{ pushed: false; why: string }>((done) => setTimeout(() => done({ pushed: false, why: "timed out" }), 25_000));
          console.log(JSON.stringify({ cron: event.cron, relay: await Promise.race([running, late]) }));
        } catch (e) {
          console.error("relay", e);
        }
      }
      if (at.getUTCHours() === 8 && at.getUTCMinutes() < 15 && env.CRANK_RECORD_PAUSED !== "1") {
        await run(await scheduledSel(env, conn, ["record"]));
      }
      break;
    case "15 8 * * *":
      await run(await scheduledSel(env, conn, ["settle", "void", "claim", "close", "sweep", "create"]));
      await writeDigest(env, conn);
      break;
    case "*/5 * * * *":
      // A Deribit or RPC failure in the fit never holds back the chain passes.
      // The fit log every FIT_LOG_EVERY_MIN minutes (default 5; 30 kept it under Workers Free's 1,000 KV writes a day).
      try {
        const minute = Math.floor(event.scheduledTime / 60_000);
        if (minute % Number(env.FIT_LOG_EVERY_MIN ?? "5") === 0) await fitOpenExpiries(env, conn, minute);
      } catch (e) {
        console.error("fit", e);
      }
      {
        const passes = fiveMinutePasses(at);
        if (passes.length > 0) await run(await scheduledSel(env, conn, passes));
      }
      break;
  }
}

export default { fetch: app.fetch, scheduled };
