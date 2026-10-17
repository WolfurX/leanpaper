//! Property tests of SPEC 5.3 that hold without settlement (I1, I2, I3, I5) and the open gates (I6), fed by the Python
//! vectors. Every expected value comes from vectors/*.json.
mod fixtures;
mod world;

use fixtures::Ticket;
use solana_signer::Signer;
use std::collections::BTreeMap;
use world::{expect_err, scenario_params, World, TS_23OCT26 as TS, USDC};

/// The first ticket the program must admit, whose mid sits clear of the envelope edges so a shift of a minute or two in
/// the clock cannot flip it.
fn first_ok(tickets: &[Ticket]) -> &Ticket {
    tickets.iter().find(|t| t.result == "ok" && t.p_mid > t.lo + 1_000 && t.p_mid + 1_000 < t.hi).unwrap()
}

#[test]
fn pricing_tickets_open_with_the_python_quote_or_refuse_with_the_python_reason() {
    let curves = fixtures::curves();
    let tickets = fixtures::tickets();
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for (n, curve) in curves.iter().enumerate() {
        let mut w = World::scenario(curve, TS);
        let owner = w.owner.insecure_clone();
        let mut seq = 0;
        for (k, t) in tickets.iter().enumerate().filter(|(_, t)| t.curve == n) {
            let res = w.open(&owner, TS, t.side, t.j, t.stake, t.net);
            if t.result == "ok" {
                if let Err(e) = &res {
                    panic!("ticket {k}: {:?}\n{}", e.err, e.meta.pretty_logs());
                }
                let p = w.position(&owner.pubkey(), seq);
                seq += 1;
                assert_eq!(
                    (p.payout, p.q_ppm, p.p_side_ppm, p.w_ppm, p.basis, p.stake, p.spot_open),
                    (t.y, t.q, t.p_side, t.w, t.b, t.stake, curve.s),
                    "ticket {k}"
                );
            } else {
                expect_err(res, &t.result);
            }
            *counts.entry(t.result.clone()).or_default() += 1;
            w.check_invariants(&[TS]);
        }
    }
    println!("admitted {} refused {}", counts["ok"], 10_000 - counts["ok"]);
    assert_eq!(counts["ok"], 7639);
    assert_eq!(counts["OutsideBand"], 2066);
    assert_eq!(counts["EnvelopeFail"], 151);
    assert_eq!(counts["OutsideLadder"], 144);
}

#[test]
fn min_payout_at_net_admits_one_above_refuses_and_one_below_admits() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = first_ok(&tickets);
    let mut w = World::scenario(&curves[t.curve], TS);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, t.net).unwrap();
    w.open(&owner, TS, t.side, t.j, t.stake, t.net - 1).unwrap();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, t.net + 1), "PayoutBelowMin");
    w.check_invariants(&[TS]);
}

#[test]
fn entry_closes_one_second_after_ts_minus_cutoff() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = tickets.iter().find(|t| t.result == "ok" && curves[t.curve].tau_s <= 43_200).unwrap();
    let curve = &curves[t.curve];
    let mut w = World::scenario(curve, TS);
    let owner = w.owner.insecure_clone();
    let params = w.config().params;
    w.set_params(leanpaper::Params { cutoff_s: curve.tau_s as u32, ..params }).unwrap();
    w.open(&owner, TS, t.side, t.j, t.stake, t.net).unwrap();
    let now = w.now();
    w.set_clock(now + 1);
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, t.net), "EntryClosed");
}

#[test]
fn curve_older_than_curve_max_age_is_refused_and_an_unposted_expiry_is_stale() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = first_ok(&tickets);
    let curve = &curves[t.curve];
    let open_at = |after: i64| {
        let mut w = World::scenario(curve, TS);
        let owner = w.owner.insecure_clone();
        let now = w.now() + after;
        w.set_clock(now);
        w.push_spot(curve.s as i64, curve.s * 10 / 10_000, -8, now);
        w.open(&owner, TS, t.side, t.j, t.stake, 0)
    };
    open_at(90).unwrap();
    expect_err(open_at(91), "CurveStale");

    let mut w = World::scenario_unposted(curve, TS, 10_000_000 * USDC, scenario_params(curve));
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "CurveStale");
}

#[test]
fn spot_older_than_max_age_or_conf_over_max_conf_is_refused_at_the_boundary() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = first_ok(&tickets);
    let curve = &curves[t.curve];
    let mut w = World::scenario(curve, TS);
    let owner = w.owner.insecure_clone();
    let (now, s) = (w.now(), curve.s as i64);
    let conf = curve.s * 10 / 10_000;
    w.push_spot(s, conf, -8, now - 400);
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.push_spot(s, conf, -8, now - 401);
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "SpotStale");
    let max_conf = curve.s * 50 / 10_000;
    w.push_spot(s, max_conf, -8, now);
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.push_spot(s, max_conf + 1, -8, now);
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "SpotConfWide");
}

#[test]
fn stake_below_min_stake_is_refused() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = first_ok(&tickets);
    let mut w = World::scenario(&curves[t.curve], TS);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, t.side, t.j, 999_999, 0), "StakeTooSmall");
    w.open(&owner, TS, t.side, t.j, 1_000_000, 0).unwrap();
}

#[test]
fn paused_and_odds_paused_stop_opens_for_the_right_signers() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    let t = first_ok(&tickets);
    let mut w = World::scenario(&curves[t.curve], TS);
    let (owner, vol, admin) = (w.owner.insecure_clone(), w.vol.insecure_clone(), w.admin.insecure_clone());
    w.pause_open(&vol).unwrap();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "Paused");
    expect_err(w.unpause_open(&vol), "ConstraintHasOne");
    w.unpause_open(&admin).unwrap();
    w.set_odds_paused_by(&vol, TS, true).unwrap();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "OddsPaused");
    expect_err(w.set_odds_paused_by(&admin, TS, false), "ConstraintHasOne");
    w.set_odds_paused(TS, false).unwrap();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
}

#[test]
fn open_position_and_post_curve_stay_inside_the_5_6_cu_budgets() {
    let (curves, tickets) = (fixtures::curves(), fixtures::tickets());
    // A strike above spot whose sigma_star lies inside the envelope's [1,500, 15,000] bp: three evaluations.
    let t = tickets
        .iter()
        .find(|t| {
            let c = &curves[t.curve];
            let k = c.base_u + t.j as u64 * c.step_u;
            let sigma = (2.0 * (k as f64 / c.s as f64).ln() / (c.tau_s as f64 / 31_536_000.0)).sqrt();
            t.result == "ok" && k > c.s && (0.2..=1.4).contains(&sigma)
        })
        .unwrap();
    let mut w = World::scenario(&curves[t.curve], TS);
    let owner = w.owner.insecure_clone();
    let open_cu = w.open(&owner, TS, t.side, t.j, t.stake, t.net).unwrap().compute_units_consumed;

    let (mid_old, mid_new, wv, _) = fixtures::stale();
    let (base, step, spot) = (65_000 * 100_000_000, 500 * 100_000_000, 81_000 * 100_000_000u64);
    let mut s = World::with(100_000 * USDC, world::default_params());
    let t0 = s.now();
    s.push_spot(spot as i64, spot * 10 / 10_000, -8, t0);
    s.create_expiry(TS, base, step).unwrap();
    s.post_curve(TS, mid_old, wv, spot).unwrap();
    s.set_clock(t0 + 908);
    let spot_new = spot * 103 / 100;
    s.push_spot(spot_new as i64, spot_new * 10 / 10_000, -8, t0 + 908);
    let post_cu = s.post_curve(TS, mid_new, wv, spot_new).unwrap().compute_units_consumed;
    println!("open_position {open_cu} CU, post_curve {post_cu} CU");
    assert!(post_cu <= 30_000, "post_curve used {post_cu}");
    assert!(open_cu <= 80_000, "open_position used {open_cu}");
}

#[test]
fn invariants_hold_through_deposit_lp_and_withdraw_lp_around_l_star() {
    let mut w = World::new();
    let depositor = w.owner.insecure_clone();
    w.fund_usdc(&depositor.pubkey(), 10_000 * USDC);
    w.deposit_lp(&depositor, 10_000 * USDC).unwrap();
    assert_eq!((w.pool().e, w.pool().e_ref), (110_000 * USDC, 105_000 * USDC));
    w.check_invariants(&[]);

    let treasury = w.fund_usdc(&solana_keypair::Keypair::new().pubkey(), 0);
    w.set_keys(None, None, None, Some(treasury)).unwrap();
    w.withdraw_lp(5_000 * USDC, &[]).unwrap();
    assert_eq!((w.pool().e, w.pool().e_ref, w.vault_amount()), (105_000 * USDC, 105_000 * USDC, 105_000 * USDC));
    assert_eq!(w.token_amount(&treasury), 5_000 * USDC);
    w.check_invariants(&[]);
}
