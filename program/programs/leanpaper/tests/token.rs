//! The LEAN mint, the Lost claim's mint_to, the near-cap mint and the faucet of SPEC 4.3 to 4.5 and 5.4. Expected
//! values come from supply.json, stake.json, pricing.json and the SPEC 9 defaults.
mod fixtures;
mod world;

use anchor_lang::{prelude::Pubkey, Space};
use fixtures::{Curve, Ticket};
use leanpaper::{Params, Position};
use solana_keypair::Keypair;
use solana_signer::Signer;
use world::{
    claimed_events, default_params, expect_err, expiry_pda, lean_ata, lean_mint_pda, pool_pda, settleable_expiry,
    World, TS_23OCT26 as TS, USDC,
};

const DAY: i64 = 86_400;
/// SPEC 5.6, the budget of `claim`.
const CLAIM_CU: u64 = 60_000;
/// SPEC 5.6, the budget of `faucet`.
const FAUCET_CU: u64 = 60_000;

fn ok(tickets: &[Ticket]) -> impl Iterator<Item = &Ticket> {
    tickets.iter().filter(|t| t.result == "ok")
}

/// The price whose `i_star` is `i_star` on the ladder of `c`: half a step above `K_(i_star - 1)`.
fn price_for(c: &Curve, i_star: u64) -> u64 {
    c.base_u + (i_star - 1) * c.step_u + c.step_u / 2
}

/// PushEarliest: records `price` (10 bp of conf) at `TS + 3`, then settles at `TS + 900`.
fn record_and_settle(w: &mut World, price: u64) {
    w.set_clock(TS + 3);
    w.push_spot(price as i64, price * 10 / 10_000, -8, TS + 3);
    w.record_settle_print(TS).unwrap();
    w.set_clock(TS + 900);
    w.settle_expiry(TS).unwrap();
}

/// An admitted Above ticket and an admitted Below ticket of one curve.
fn both_sides(tickets: &[Ticket]) -> (&Ticket, &Ticket) {
    let above = ok(tickets).filter(|t| t.side == 0).find(|a| ok(tickets).any(|b| b.curve == a.curve && b.side == 1));
    let above = above.unwrap();
    (above, ok(tickets).find(|b| b.curve == above.curve && b.side == 1).unwrap())
}

/// An open Above position of `basis` at strike 5 for the world's owner, forged at `seq` in the expiry at `ts`; it
/// loses at the settle of a forged expiry (`i_star` 1).
fn forged_position(w: &World, ts: i64, seq: u64, basis: u64) -> Position {
    let owner = w.owner.pubkey();
    let seeds: &[&[u8]] = &[leanpaper::POSITION_SEED, owner.as_ref(), &seq.to_le_bytes()];
    Position {
        owner,
        expiry: expiry_pda(ts),
        rent_payer: w.house.pubkey(),
        stake: 0,
        payout: 0,
        q_ppm: 0,
        p_side_ppm: 0,
        w_ppm: 0,
        basis,
        spot_open: 0,
        opened_ts: 0,
        seq,
        side: 0,
        strike_idx: 5,
        status: 0,
        bump: Pubkey::find_program_address(seeds, &leanpaper::ID).1,
    }
}

/// The LEAN mint is Token-2022, 170 bytes, NonTransferable, 6 decimals, the pool as authority and no freeze authority.
fn assert_lean_mint(w: &World) {
    let mint = w.svm.get_account(&lean_mint_pda()).unwrap();
    assert_eq!(mint.owner, anchor_spl::token_2022::ID);
    assert_eq!(mint.data.len(), 170);
    assert_eq!(mint.data[0..4], [1, 0, 0, 0], "mint authority present");
    assert_eq!(mint.data[4..36], pool_pda().to_bytes());
    assert_eq!(mint.data[36..44], [0; 8], "supply 0");
    assert_eq!((mint.data[44], mint.data[45]), (6, 1), "6 decimals, initialized");
    assert_eq!(mint.data[46..50], [0; 4], "no freeze authority");
    assert_eq!(mint.data[165], 1, "AccountType::Mint");
    assert_eq!(mint.data[166..168], [9, 0], "NonTransferable");
}

#[test]
fn initialize_creates_the_non_transferable_lean_mint_with_six_decimals_and_the_pool_as_authority_even_when_its_address_was_prefunded(
) {
    let w = World::new();
    assert_eq!(w.config().token_mint, lean_mint_pda());
    assert_lean_mint(&w);

    // One lamport sent to the PDA first would make a raw create_account fail "already in use".
    let mut w = World::fresh();
    w.svm.airdrop(&lean_mint_pda(), 1).unwrap();
    w.initialize(default_params(), 100_000 * USDC).unwrap();
    assert_lean_mint(&w);
}

#[test]
fn settle_writes_the_python_rate_e_and_lost_claims_mint_the_python_mint_i_then_r0_is_immutable() {
    let v = fixtures::load("supply.json");
    let defaults = default_params();
    let p = &v["params"];
    let got = (fixtures::u64(&p["r0"]), fixtures::u64(&p["h_flat"]), fixtures::u64(&p["s_p"]));
    assert_eq!(got, (defaults.r0, defaults.h_flat, defaults.s_p));
    assert_eq!(fixtures::u128(&v["cap"]), defaults.r0 as u128 * (defaults.h_flat as u128 + defaults.s_p as u128));

    let mut w = World::with(100_000 * USDC, defaults);
    let (owner, house) = (w.owner.insecure_clone(), w.house.insecure_clone());
    let mut seq = 0;
    let mut first_mint = true;
    for (n, x) in v["expiries"].as_array().unwrap().iter().enumerate().filter(|(n, _)| n % 10 == 0) {
        let (h, b_e) = (fixtures::u128(&x["h"]), fixtures::u64(&x["B_e"]));
        let ts = TS + n as i64 * DAY;
        let mints = x["mints"].as_array().unwrap();
        let mut pool = w.pool();
        pool.h = h;
        w.write_pool(&pool);
        let mut e = settleable_expiry(ts);
        e.total_basis = b_e;
        e.n_open = mints.len() as u32;
        w.add_expiry(&e);
        for (k, m) in mints.iter().enumerate() {
            w.write_position(&forged_position(&w, ts, seq + k as u64, fixtures::u64(&m["b"])));
        }
        w.settle_forged(ts).unwrap();
        assert_eq!(w.expiry(ts).rate_e, fixtures::u64(&x["rate_e"]), "expiry {n}");
        assert_eq!(w.pool().h, h + b_e as u128, "expiry {n}");

        for (k, m) in mints.iter().enumerate() {
            let (lean, minted) = (w.lean_balance(&owner.pubkey()), w.pool().total_minted);
            w.claim_lost(&house, &owner.pubkey(), seq + k as u64).unwrap();
            let mint = fixtures::u128(&m["mint"]);
            assert_eq!(w.lean_balance(&owner.pubkey()) - lean, mint as u64, "expiry {n} mint {k}");
            assert_eq!(w.pool().total_minted - minted, mint, "expiry {n} mint {k}");
            if first_mint {
                expect_err(w.set_params(Params { r0: 101, ..defaults }), "Immutable");
                first_mint = false;
            }
        }
        seq += mints.len() as u64;
    }
    assert!(!first_mint, "a claim minted");
}

#[test]
fn near_cap_h_mints_the_python_remainder_and_total_minted_never_exceeds_the_cap() {
    let v = fixtures::load("stake.json");
    let c = &v["cap"];
    let (supply_before, cap) = (fixtures::u128(&c["supply_before"]), fixtures::u128(&c["cap"]));
    let mut w = World::new();
    let mut pool = w.pool();
    pool.h = fixtures::u128(&c["h"]);
    pool.total_minted = supply_before;
    w.write_pool(&pool);
    w.write_mint_supply(&lean_mint_pda(), supply_before as u64);

    let (owner, house) = (w.owner.insecure_clone(), w.house.insecure_clone());
    let mut e = settleable_expiry(TS);
    e.total_basis = fixtures::u64(&c["B_e"]);
    e.n_open = 1;
    w.add_expiry(&e);
    w.write_position(&forged_position(&w, TS, 0, fixtures::u64(&c["b"])));
    w.settle_forged(TS).unwrap();
    assert_eq!(w.expiry(TS).rate_e, fixtures::u64(&c["rate_e"]));
    w.claim_lost(&house, &owner.pubkey(), 0).unwrap();

    let mint = fixtures::u128(&c["mint"]);
    assert_eq!(w.pool().total_minted, supply_before + mint);
    assert!(w.pool().total_minted <= cap, "the cap holds");
    assert_eq!(w.lean_balance(&owner.pubkey()) as u128, mint);
    w.check_invariants(&[TS]);
}

#[test]
fn won_claim_with_owner_lean_and_lost_claim_with_owner_usdc_are_refused_and_no_ata_is_created() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let (above, below) = both_sides(&tickets);
    let c = &curves[above.curve];
    let mut w = World::scenario(c, TS);
    let (owner, house) = (w.owner.insecure_clone(), w.house.insecure_clone());
    let usdc_ata = world::ata(&owner.pubkey(), &w.usdc_mint);
    let lean = lean_ata(&owner.pubkey());
    w.open(&owner, TS, above.side, above.j, above.stake, above.net).unwrap();
    w.open(&owner, TS, below.side, below.j, below.stake, below.net).unwrap();
    // A print past both strikes: the Above position (0) wins and the Below position (1) loses.
    record_and_settle(&mut w, price_for(c, above.j.max(below.j) as u64 + 1));
    w.close_account(usdc_ata);

    let won = w.claim_ix(house.pubkey(), &owner.pubkey(), 0, Some(usdc_ata), Some(lean));
    expect_err(w.send(won, &[&house]), "WrongClaimAccounts");
    assert!(w.svm.get_account(&usdc_ata).is_none() && w.svm.get_account(&lean).is_none());
    for (usdc, lean_arg) in [(Some(usdc_ata), None), (None, None)] {
        let lost = w.claim_ix(house.pubkey(), &owner.pubkey(), 1, usdc, lean_arg);
        expect_err(w.send(lost, &[&house]), "WrongClaimAccounts");
        assert!(w.svm.get_account(&usdc_ata).is_none() && w.svm.get_account(&lean).is_none());
    }

    // The loss creates the 174-byte LEAN ATA at the fee payer's cost and mints r0 x basis (the first 2,000 USDC of
    // basis sit on the flat part of the curve).
    let before = w.svm.get_balance(&house.pubkey()).unwrap();
    let meta = w.claim_lost(&house, &owner.pubkey(), 1).unwrap();
    let after = w.svm.get_balance(&house.pubkey()).unwrap();
    let rent = w.svm.minimum_balance_for_rent_exemption(174);
    let position_rent = w.svm.minimum_balance_for_rent_exemption(8 + Position::INIT_SPACE);
    assert_eq!(after + rent + meta.fee, before + position_rent, "the house pays the ATA and gets the Position rent");
    assert_eq!(w.svm.get_account(&lean).unwrap().data.len(), 174);
    let mint = default_params().r0 as u128 * below.b as u128;
    assert!(mint > 0 && below.b < default_params().h_flat);
    assert_eq!(claimed_events(&meta)[0].mint, mint);
    assert_eq!(w.lean_balance(&owner.pubkey()) as u128, mint);
    assert_eq!(w.pool().total_minted, mint);
    println!("claim (Lost) with the LEAN ATA created: {} CU", meta.compute_units_consumed);
    assert!(meta.compute_units_consumed <= CLAIM_CU, "claim used {}", meta.compute_units_consumed);

    w.claim(&house, &owner.pubkey(), 0).unwrap();
    assert_eq!(w.usdc_balance(&owner.pubkey()), above.net);
}

#[test]
fn five_lost_claims_each_creating_a_lean_ata_leave_five_claimed_events_in_the_logs() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let (above, _) = both_sides(&tickets);
    let c = &curves[above.curve];
    let mut w = World::scenario(c, TS);
    let house = w.house.insecure_clone();
    let owners: Vec<Keypair> = (0..5).map(|i| Keypair::new_from_array([20 + i; 32])).collect();
    for owner in &owners {
        w.fund_usdc(&owner.pubkey(), above.stake);
        w.open_as(&house, owner, TS, above.side, above.j, above.stake, above.net).unwrap();
    }
    // A print below the ladder: every Above position loses.
    record_and_settle(&mut w, c.base_u - 1);
    assert_eq!(w.expiry(TS).i_star, 0);

    let ixs: Vec<_> = owners
        .iter()
        .map(|o| w.claim_ix(house.pubkey(), &o.pubkey(), 0, None, Some(lean_ata(&o.pubkey()))))
        .collect();
    let meta = w.send_ixs(&ixs, &[&house]).unwrap_or_else(|e| panic!("{:?}\n{}", e.err, e.meta.pretty_logs()));
    let events = claimed_events(&meta);
    assert_eq!(events.len(), 5, "every claim's event survived the log limit\n{}", meta.pretty_logs());
    let mint = default_params().r0 as u128 * above.b as u128;
    assert!(5 * above.b < default_params().h_flat, "the five bases sit on the flat part of the curve");
    for (event, owner) in events.iter().zip(&owners) {
        assert_eq!((event.owner, event.mint), (owner.pubkey(), mint));
        assert_eq!(w.lean_balance(&owner.pubkey()) as u128, event.mint);
    }
    assert_eq!(w.expiry(TS).n_open, 0);
}

#[test]
fn faucet_creates_the_usdc_ata_at_the_fee_payers_cost_mints_100_usdc_and_refuses_before_the_cooldown() {
    let mut w = World::new();
    let (house, owner) = (w.house.insecure_clone(), Keypair::new_from_array([30; 32]));
    assert!(w.svm.get_account(&owner.pubkey()).is_none() && w.usdc_balance(&owner.pubkey()) == 0);
    let before = w.svm.get_balance(&house.pubkey()).unwrap();
    let now = w.now();
    let meta = w.faucet(&house, &owner).unwrap();
    let after = w.svm.get_balance(&house.pubkey()).unwrap();
    assert_eq!(w.usdc_balance(&owner.pubkey()), 100 * USDC);
    assert_eq!(w.user(&owner.pubkey()).faucet_at, now);
    let rent = |bytes: usize| w.svm.minimum_balance_for_rent_exemption(bytes);
    assert_eq!(before - after, rent(8 + leanpaper::User::INIT_SPACE) + rent(165) + meta.fee);
    println!("faucet with the User and the ATA created: {} CU", meta.compute_units_consumed);
    assert!(meta.compute_units_consumed <= FAUCET_CU, "faucet used {}", meta.compute_units_consumed);

    expect_err(w.faucet(&house, &owner), "FaucetCooldown");
    w.set_clock(now + 86_399);
    expect_err(w.faucet(&house, &owner), "FaucetCooldown");
    w.set_clock(now + 86_400);
    w.faucet(&house, &owner).unwrap();
    assert_eq!(w.usdc_balance(&owner.pubkey()), 200 * USDC);
    w.check_invariants(&[]);
}
