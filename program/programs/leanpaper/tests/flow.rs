//! One scripted USDC flow of vectors/settle.json run through record, settle, claim and close, and the CU budgets of
//! SPEC 5.6 for the settlement side. Every expected number comes from the Python ledger.
mod fixtures;
mod world;

use solana_signer::Signer;

/// SPEC 5.6, the budget of `claim`.
const CLAIM_CU: u64 = 60_000;

fn n(v: &serde_json::Value) -> u64 {
    fixtures::u64(v)
}

#[test]
fn flow_opens_both_sides_records_settles_claims_all_and_closes_to_the_python_ledger() {
    let v = fixtures::load("settle.json");
    let mints = &fixtures::load("stake.json")["flows"]["flow"];
    let flow = &v["flow"];
    let r = world::replay(flow, mints, |r| {
        r.w.check_invariants(&r.expiries);
        for (ts, seqs) in &r.unclaimed {
            r.w.check_owed(*ts, &r.w.owner.pubkey(), seqs);
        }
    });
    let ops = flow["ops"].as_array().unwrap();
    let outcomes = |name: &str| ops.iter().filter(|o| o["outcome"] == name).count();
    assert_eq!(ops.iter().filter(|o| o["op"] == "open").count(), 16);
    assert!(outcomes("Won") >= 1 && outcomes("Lost") >= 1, "both sides of the print are claimed");

    // The pool held more than l_star at the settle, so the sweep took e down to max(l_star, r) and stakers got it.
    let settle = ops.iter().find(|o| o["op"] == "settle").unwrap();
    let l_star = n(&flow["params"]["l_star"]);
    assert_eq!(n(&settle["pool"]["e"]), l_star.max(n(&settle["pool"]["r"])));
    let fees = n(&settle["fee_win"]) + n(&settle["carve"]);
    assert!(n(&settle["pool"]["staker_pool"]) > fees / 2, "the sweep reached the stakers");
    let pool = r.w.pool();
    assert_eq!((pool.e, pool.r, pool.unclaimed), (n(&flow["final"]["e"]), 0, 0));
    assert_eq!(pool.dev_accrued, n(&flow["final"]["dev_accrued"]));

    // Every loser minted the Python mint_i: the pool, the LEAN supply and the log agree, nobody staked, and the
    // whole staker half sits in the carry.
    let log = mints.as_object().unwrap().values();
    let minted: Vec<u128> = log.filter_map(|m| m.get("mint")).map(fixtures::u128).collect();
    assert_eq!(minted.len(), outcomes("Lost"));
    assert!(minted.iter().any(|m| *m > 0), "a Lost claim minted LEAN");
    assert_eq!(pool.total_minted, minted.iter().sum::<u128>());
    assert_eq!(r.w.mint_supply(&world::lean_mint_pda()) as u128, pool.total_minted);
    assert_eq!(pool.staked_total, 0);
    assert_eq!(pool.staker_carry, pool.staker_pool);
}

#[test]
fn record_settle_and_claim_stay_inside_the_5_6_cu_budgets() {
    let v = fixtures::load("settle.json");
    let heaviest = v["i13"].as_array().unwrap().last().unwrap();
    assert_eq!(n(&heaviest["winners"]), 30);
    let mints = &fixtures::load("stake.json")["flows"];
    let (push, hermes) =
        (world::replay(&v["flow"], &mints["flow"], |_| {}), world::replay(heaviest, &mints["i13"][11], |_| {}));
    let cu = |r: &world::Replay, kind: &str| r.cu[kind];
    let record = cu(&push, "record");
    let settle = cu(&push, "settle").max(cu(&hermes, "settle"));
    let claim = cu(&push, "claim").max(cu(&hermes, "claim"));
    println!(
        "record_settle_print {record} CU, settle_expiry {} CU (PushEarliest) {} CU (HermesUnique, 30 winners), \
         claim {claim} CU",
        cu(&push, "settle"),
        cu(&hermes, "settle")
    );
    assert!(record <= 20_000, "record_settle_print used {record}");
    assert!(settle <= 40_000, "settle_expiry used {settle}");
    assert!(claim <= CLAIM_CU, "claim used {claim}");
}
