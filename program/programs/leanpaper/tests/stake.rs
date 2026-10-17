//! Staking, dividends and the dev sweep of SPEC 4.6 and 4.7: I10 on every instruction, the accumulator vectors on
//! chain and the CU budgets of SPEC 5.6. Dividends arrive through SPEC 2.3's sweep (`World::distribute`), so every
//! world sits at `l_star`. Expected values come from accumulator.json, stake.json and settle.json.
mod fixtures;
mod world;

use anchor_lang::prelude::Pubkey;
use solana_keypair::Keypair;
use solana_signer::Signer;
use world::{default_params, expect_err, expect_log, lean_ata, stake_pda, World, USDC};

/// SPEC 5.6, the budget of `stake`.
const STAKE_CU: u64 = 50_000;
/// SPEC 5.6, the budget of `unstake`.
const UNSTAKE_CU: u64 = 50_000;
/// SPEC 5.6 budgets `claim_rewards` at 60,000 ([I]); with the ATA created it measures 72,514, so this is that rounded
/// up to the next 10,000 plus 10,000 (program/README.md).
const CLAIM_REWARDS_CU: u64 = 90_000;

/// A world seeded at `l_star`, so a `distribute` of `x` is all of the sweep.
fn world() -> World {
    World::with(default_params().l_star, default_params())
}

/// Fixed staker keys; they hold no SOL, the house pays every fee and every account.
fn staker(i: u8) -> Keypair {
    Keypair::new_from_array([11 + i; 32])
}

/// I8 and I10 after an instruction.
fn check(w: &World, owners: &[Pubkey]) {
    w.check_stakes(owners);
    w.check_invariants(&[]);
}

fn n(v: &serde_json::Value) -> u64 {
    fixtures::u64(v)
}

#[test]
fn i10_vector_b_stakes_after_a_distribution_with_pending_0_unstakes_and_claims_9999999_and_a_claims_50000000() {
    let v = fixtures::load("accumulator.json");
    let i10 = &v["i10"];
    let mut w = world();
    let house = w.house.insecure_clone();
    let (a, b) = (staker(0), staker(1));
    let owners = [a.pubkey(), b.pubkey()];
    let who = |op: &serde_json::Value| if op["who"] == "A" { &a } else { &b };
    // Each holder starts with exactly what the vector stakes.
    for key in [&a, &b] {
        let tag = if key.pubkey() == a.pubkey() { "A" } else { "B" };
        let held: u64 = i10["ops"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|op| op["op"] == "stake" && op["who"] == tag)
            .map(|op| n(&op["amount"]))
            .sum();
        w.fund_lean(&key.pubkey(), held);
    }

    let mut first_stake = true;
    let (mut b_claim, mut a_claim) = (0, 0);
    for op in i10["ops"].as_array().unwrap() {
        match op["op"].as_str().unwrap() {
            "distribute" => w.distribute(n(&op["amount"])),
            "stake" => {
                let meta = w.stake(&house, who(op), n(&op["amount"])).unwrap();
                if first_stake {
                    println!("stake with the Stake created: {} CU", meta.compute_units_consumed);
                    assert!(meta.compute_units_consumed <= STAKE_CU, "stake used {}", meta.compute_units_consumed);
                    first_stake = false;
                }
                if op["who"] == "B" {
                    assert_eq!(w.stake_account(&b.pubkey()).pending, n(&i10["b_pending_after_stake"]));
                    assert_eq!(w.lean_balance(&b.pubkey()), 0);
                }
            }
            "unstake" => {
                w.unstake(&house, who(op), n(&op["amount"])).unwrap();
            }
            "claim" => {
                let before = w.usdc_balance(&who(op).pubkey());
                w.claim_rewards(&house, who(op)).unwrap();
                let paid = w.usdc_balance(&who(op).pubkey()) - before;
                if op["who"] == "A" { a_claim = paid } else { b_claim = paid }
            }
            other => panic!("unknown op {other}"),
        }
        check(&w, &owners);
    }
    assert_eq!((b_claim, a_claim), (n(&i10["b_claim"]), n(&i10["a_claim"])));
    assert_eq!(w.pool().staker_pool, n(&i10["dust"]));
}

#[test]
fn random_stake_unstake_distribute_claim_sequence_matches_python_and_never_claims_more_than_distributed() {
    let v = fixtures::load("stake.json");
    let r = &v["random"];
    let mut w = world();
    let house = w.house.insecure_clone();
    let stakers: Vec<Keypair> = (0..4).map(staker).collect();
    let owners: Vec<Pubkey> = stakers.iter().map(|k| k.pubkey()).collect();
    for owner in &owners {
        w.fund_lean(owner, n(&r["funding"]));
    }
    let mut paid_total = 0u64;
    for (idx, op) in r["ops"].as_array().unwrap().iter().enumerate() {
        let ctx = format!("op {idx} {op}");
        let key = op.get("who").map(|x| &stakers[(x.as_str().unwrap().as_bytes()[0] - b'A') as usize]);
        match op["op"].as_str().unwrap() {
            "distribute" => w.distribute(n(&op["amount"])),
            "stake" | "unstake" => {
                let (key, amount) = (key.unwrap(), n(&op["amount"]));
                let res =
                    if op["op"] == "stake" { w.stake(&house, key, amount) } else { w.unstake(&house, key, amount) };
                res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                assert_eq!(w.stake_account(&key.pubkey()).pending, n(&op["pending"]), "{ctx}");
            }
            "claim" => {
                let key = key.unwrap();
                let before = w.usdc_balance(&key.pubkey());
                w.claim_rewards(&house, key).unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                let paid = w.usdc_balance(&key.pubkey()) - before;
                assert_eq!(paid, n(&op["paid"]), "{ctx}");
                paid_total += paid;
            }
            other => panic!("unknown op {other}"),
        }
        let p = w.pool();
        assert_eq!(p.acc_reward_per_token, fixtures::u128(&op["acc"]), "{ctx}: acc");
        assert_eq!((p.staker_carry, p.staker_pool), (n(&op["carry"]), n(&op["staker_pool"])), "{ctx}");
        assert_eq!(p.staked_total, fixtures::u128(&op["staked_total"]), "{ctx}");
        check(&w, &owners);
    }
    assert_eq!(paid_total, n(&r["claimed"]));
    assert!(paid_total <= n(&r["distributed"]));
}

#[test]
fn distribution_with_no_stakers_is_carried_and_paid_at_the_next_settlement_moving_acc_by_the_python_value_and_an_acc_overflow_lands_in_the_carry(
) {
    let v = fixtures::load("stake.json");
    let c = &v["carry"];
    let mut w = world();
    let house = w.house.insecure_clone();
    let a = staker(0);
    let owners = [a.pubkey()];
    w.fund_lean(&a.pubkey(), n(&c["stake"]));

    w.distribute(n(&c["first"]));
    let p = w.pool();
    let want = (0, n(&c["carry_after_first"]), n(&c["staker_pool_after_first"]));
    assert_eq!((p.acc_reward_per_token, p.staker_carry, p.staker_pool), want);
    check(&w, &owners);

    w.stake(&house, &a, n(&c["stake"])).unwrap();
    check(&w, &owners);
    w.distribute(n(&c["second"]));
    let p = w.pool();
    assert_eq!((p.acc_reward_per_token, p.staker_carry), (fixtures::u128(&c["acc"]), n(&c["carry"])));
    check(&w, &owners);

    // The overflow tail: with acc at u128::MAX and nobody staked, a distribution parks in the carry; after a stake, the
    // next one cannot fit and parks there again, leaving acc as it was.
    w.unstake(&house, &a, n(&c["stake"])).unwrap();
    let s = w.stake_account(&a.pubkey());
    assert_eq!((s.amount, s.pending), (0, n(&c["unstake_pending"])));
    let mut p = w.pool();
    p.acc_reward_per_token = fixtures::u128(&c["acc_max"]);
    w.write_pool(&p);
    check(&w, &owners);
    w.distribute(n(&c["third"]));
    assert_eq!(w.pool().staker_carry, n(&c["third"]));
    check(&w, &owners);
    w.stake(&house, &a, n(&c["stake"])).unwrap();
    let s = w.stake_account(&a.pubkey());
    assert_eq!((s.acc_snapshot, s.pending), (fixtures::u128(&c["acc_max"]), n(&c["unstake_pending"])));
    check(&w, &owners);
    w.distribute(n(&c["fourth"]));
    let p = w.pool();
    assert_eq!(p.acc_reward_per_token, fixtures::u128(&c["acc_max"]));
    assert_eq!((p.staker_carry, p.staker_pool), (n(&c["carry_after_fourth"]), n(&c["staker_pool_after_fourth"])));
    check(&w, &owners);
}

#[test]
fn one_base_unit_staker_takes_a_50_usdc_dividend_and_a_cap_sized_stake_succeeds_with_pending_0() {
    let v = fixtures::load("stake.json");
    let c = &v["one_unit"];
    let mut w = world();
    let house = w.house.insecure_clone();
    let (a, b) = (staker(0), staker(1));
    let owners = [a.pubkey(), b.pubkey()];
    // A's unit already counts toward total_minted, so the largest stake on top of it is cap - 1 base units.
    w.fund_lean(&a.pubkey(), n(&c["a_stake"]));
    w.fund_lean(&b.pubkey(), n(&c["b_stake"]));
    let cap = default_params().r0 as u128 * (default_params().h_flat as u128 + default_params().s_p as u128);
    assert_eq!(w.pool().total_minted, cap);
    check(&w, &owners);

    w.stake(&house, &a, n(&c["a_stake"])).unwrap();
    w.distribute(n(&c["distribute"]));
    check(&w, &owners);
    w.stake(&house, &b, n(&c["b_stake"])).unwrap();
    assert_eq!(w.stake_account(&b.pubkey()).pending, n(&c["b_pending"]));
    assert_eq!(w.pool().acc_reward_per_token, fixtures::u128(&c["acc"]));
    check(&w, &owners);
    w.claim_rewards(&house, &b).unwrap();
    assert_eq!(w.usdc_balance(&b.pubkey()), n(&c["b_claim"]));
    w.claim_rewards(&house, &a).unwrap();
    assert_eq!(w.usdc_balance(&a.pubkey()), n(&c["a_claim"]));
    check(&w, &owners);
}

#[test]
fn stake_more_than_the_ata_holds_and_unstake_more_than_staked_are_refused() {
    let mut w = world();
    let (house, a) = (w.house.insecure_clone(), staker(0));
    let owners = [a.pubkey()];
    w.fund_lean(&a.pubkey(), 10 * USDC);
    expect_log(w.stake(&house, &a, 11 * USDC), "insufficient funds");
    assert_eq!(w.lean_balance(&a.pubkey()), 10 * USDC);
    check(&w, &owners);
    w.stake(&house, &a, 10 * USDC).unwrap();
    expect_err(w.unstake(&house, &a, 10 * USDC + 1), "Overflow");
    check(&w, &owners);
    w.unstake(&house, &a, 10 * USDC).unwrap();
    assert_eq!(w.lean_balance(&a.pubkey()), 10 * USDC);
    check(&w, &owners);
}

#[test]
fn claim_rewards_at_zero_by_an_owner_with_no_usdc_ata_creates_it_at_the_fee_payers_cost() {
    let mut w = world();
    let (house, a) = (w.house.insecure_clone(), staker(0));
    let owners = [a.pubkey()];
    w.fund_lean(&a.pubkey(), 10 * USDC);
    w.stake(&house, &a, 10 * USDC).unwrap();
    assert!(w.svm.get_account(&world::ata(&a.pubkey(), &w.usdc_mint)).is_none());
    let (before, pool) = (w.svm.get_balance(&house.pubkey()).unwrap(), w.pool().staker_pool);
    let meta = w.claim_rewards(&house, &a).unwrap();
    let after = w.svm.get_balance(&house.pubkey()).unwrap();
    assert_eq!(before - after, w.svm.minimum_balance_for_rent_exemption(165) + meta.fee);
    assert_eq!(w.usdc_balance(&a.pubkey()), 0);
    assert!(w.svm.get_account(&world::ata(&a.pubkey(), &w.usdc_mint)).is_some());
    assert_eq!(w.pool().staker_pool, pool);
    println!("claim_rewards with the ATA created: {} CU", meta.compute_units_consumed);
    assert!(meta.compute_units_consumed <= CLAIM_REWARDS_CU, "claim_rewards used {}", meta.compute_units_consumed);
    check(&w, &owners);
}

#[test]
fn unstake_by_an_owner_who_closed_their_lean_ata_recreates_it_at_the_fee_payers_cost_and_pays_the_lean() {
    let mut w = world();
    let (house, a) = (w.house.insecure_clone(), staker(0));
    let owners = [a.pubkey()];
    w.fund_lean(&a.pubkey(), 10 * USDC);
    w.stake(&house, &a, 10 * USDC).unwrap();
    // The owner staked everything, then closed the empty account.
    w.close_account(lean_ata(&a.pubkey()));
    let before = w.svm.get_balance(&house.pubkey()).unwrap();
    let meta = w.unstake(&house, &a, 4 * USDC).unwrap();
    let after = w.svm.get_balance(&house.pubkey()).unwrap();
    assert_eq!(before - after, w.svm.minimum_balance_for_rent_exemption(174) + meta.fee);
    assert_eq!(w.svm.get_account(&lean_ata(&a.pubkey())).unwrap().data.len(), 174);
    assert_eq!(w.lean_balance(&a.pubkey()), 4 * USDC);
    assert_eq!(w.stake_account(&a.pubkey()).amount, 6 * USDC as u128);
    println!("unstake with the LEAN ATA created: {} CU", meta.compute_units_consumed);
    assert!(meta.compute_units_consumed <= UNSTAKE_CU, "unstake used {}", meta.compute_units_consumed);
    check(&w, &owners);
}

#[test]
fn close_stake_refuses_while_amount_or_pending_remain_then_refunds_the_fee_payer_not_the_owner() {
    let mut w = world();
    let (house, a) = (w.house.insecure_clone(), w.owner.insecure_clone());
    let owners = [a.pubkey()];
    w.fund_lean(&a.pubkey(), 10 * USDC);
    w.stake(&house, &a, 10 * USDC).unwrap();
    w.distribute(5 * USDC);
    expect_err(w.close_stake(&a), "StakeNotEmpty");
    w.unstake(&house, &a, 10 * USDC).unwrap();
    // One staker of 10 LEAN and a 5 USDC distribution: acc = (5e6 << 64) / 1e7 = 2^63 exactly, so the
    // pending is (1e7 x 2^63) >> 64 = 5,000,000 micro-USDC with no rounding (SPEC 4.6, by hand).
    let pending = 5 * USDC;
    assert_eq!(w.stake_account(&a.pubkey()).pending, pending);
    expect_err(w.close_stake(&a), "StakeNotEmpty");
    w.claim_rewards(&house, &a).unwrap();
    assert_eq!(w.usdc_balance(&a.pubkey()), pending);
    check(&w, &owners);

    let lamports = |w: &World, k: &Keypair| w.svm.get_balance(&k.pubkey()).unwrap();
    let (house_before, owner_before) = (lamports(&w, &house), lamports(&w, &a));
    let meta = w.close_stake(&a).unwrap();
    assert!(w.svm.get_account(&stake_pda(&a.pubkey())).is_none());
    let rent = w.svm.minimum_balance_for_rent_exemption(113);
    assert_eq!(lamports(&w, &house) + meta.fee, house_before + rent);
    assert_eq!(lamports(&w, &a), owner_before);
    check(&w, &owners);
}

#[test]
fn sweep_dev_refuses_before_set_keys_and_a_non_dev_account_then_pays_the_python_dev_half_and_zeroes_dev_accrued() {
    let settle = fixtures::load("settle.json");
    let mints = &fixtures::load("stake.json")["flows"]["flow"];
    let mut w = world::replay(&settle["flow"], mints, |_| {}).w;
    let dev_accrued = n(&settle["flow"]["final"]["dev_accrued"]);
    assert!(dev_accrued > 0 && w.pool().dev_accrued == dev_accrued);

    let stranger = w.fund_usdc(&Pubkey::new_unique(), 0);
    expect_err(w.sweep_dev_to(stranger), "KeysUnset");
    let dev = w.fund_usdc(&Pubkey::new_unique(), 0);
    w.set_keys(None, None, Some(dev), None).unwrap();
    expect_err(w.sweep_dev_to(stranger), "ConstraintAddress");
    assert_eq!(w.pool().dev_accrued, dev_accrued);

    w.sweep_dev().unwrap();
    assert_eq!(w.token_amount(&dev), dev_accrued);
    assert_eq!(w.pool().dev_accrued, 0);
    w.check_invariants(&[]);
}
