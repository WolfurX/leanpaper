mod fixture;

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountSerialize, InstructionData, ToAccountMetas,
    },
    litesvm::LiteSVM,
    pyth_solana_receiver_sdk::price_update::{PriceFeedMessage, PriceUpdateV2, VerificationLevel},
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    std::str::FromStr,
};

const TS: i64 = 1_792_137_600 + 86_400;
const S_REF: u64 = 81_470_000_000;
const BASE: u64 = 65_000_000_000;
const STEP: u64 = 500_000_000;
const RECEIVER: &str = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
const BTC: &str = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";

fn setup() -> (LiteSVM, Keypair) {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/lean_spike.so"));
    svm.add_program(lean_spike::id(), bytes).unwrap();
    let payer = Keypair::new();
    svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
    (svm, payer)
}

fn send(svm: &mut LiteSVM, payer: &Keypair, ix: Instruction) -> Result<litesvm::types::TransactionMetadata, String> {
    let bh = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &bh);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[payer]).unwrap();
    svm.send_transaction(tx).map_err(|e| format!("{:?}", e))
}

fn expiry_pda() -> Pubkey {
    Pubkey::find_program_address(&[lean_spike::constants::EXPIRY_SEED, &TS.to_le_bytes()], &lean_spike::id()).0
}

fn init_expiry(svm: &mut LiteSVM, payer: &Keypair, mid: [u32; 64], cap: u64) {
    init_expiry_at(svm, payer, mid, cap, S_REF)
}

fn init_expiry_at(svm: &mut LiteSVM, payer: &Keypair, mid: [u32; 64], cap: u64, s_ref: u64) {
    let ix = Instruction::new_with_bytes(
        lean_spike::id(),
        &lean_spike::instruction::InitExpiry { ts: TS, mid, w: fixture::W, s_ref, base: BASE, step: STEP, cap }.data(),
        lean_spike::accounts::InitExpiry { payer: payer.pubkey(), expiry: expiry_pda(), system_program: system_program::ID }
            .to_account_metas(None),
    );
    send(svm, payer, ix).expect("init_expiry");
}

fn open_ix(payer: &Keypair, side: u8, idx: u8, k: u64, s: u64, secs: u64) -> Instruction {
    Instruction::new_with_bytes(
        lean_spike::id(),
        &lean_spike::instruction::SumLiab {
            args: lean_spike::OpenArgs { s, k, side, strike_idx: idx, stake: 10_000_000, secs, m: 20_000, exposure_after_ppm: 0 },
        }
        .data(),
        lean_spike::accounts::SumLiab { signer: payer.pubkey(), expiry: expiry_pda() }.to_account_metas(None),
    )
}

fn liab(svm: &LiteSVM) -> Vec<u64> {
    let d = svm.get_account(&expiry_pda()).unwrap().data;
    (0..65).map(|j| u64::from_le_bytes(d[8 + j * 8..16 + j * 8].try_into().unwrap())).collect()
}

const SECS: u64 = 535_680; // 6.2 d

#[test]
fn sum_liab_above_and_below() {
    let (mut svm, payer) = setup();
    init_expiry(&mut svm, &payer, fixture::MID, 1_000_000_000);

    // Above 84,000 (idx 38): python expects q = 268_439, payout = 37_252_411 on liab[39..=64]
    let meta = send(&mut svm, &payer, open_ix(&payer, 0, 38, 84_000_000_000, S_REF, SECS)).expect("above");
    eprintln!("CU sum_liab above (idx 38, 26 adds): {}", meta.compute_units_consumed);
    let l = liab(&svm);
    assert_eq!(l[38], 0);
    assert_eq!(l[39], 37_252_411);
    assert_eq!(l[64], 37_252_411);
    assert_eq!(l[0], 0);

    // Below 80,000 (idx 30): python expects q = 377_264, payout = 26_506_637 on liab[0..=30]
    let meta = send(&mut svm, &payer, open_ix(&payer, 1, 30, 80_000_000_000, S_REF, SECS)).expect("below");
    eprintln!("CU sum_liab below (idx 30, 31 adds): {}", meta.compute_units_consumed);
    let l = liab(&svm);
    assert_eq!(l[0], 26_506_637);
    assert_eq!(l[30], 26_506_637);
    assert_eq!(l[31], 0);
    assert_eq!(l[39], 37_252_411);

    svm.expire_blockhash();
    let meta = send(&mut svm, &payer, open_ix(&payer, 0, 38, 84_000_000_000, S_REF, SECS)).expect("above again");
    eprintln!("CU sum_liab above again: {}", meta.compute_units_consumed);
    assert_eq!(liab(&svm)[64], 2 * 37_252_411);
}

#[test]
fn sum_liab_cap_breach_and_sanity_fail() {
    let (mut svm, payer) = setup();
    init_expiry(&mut svm, &payer, fixture::MID, 30_000_000); // cap below one payout
    let err = send(&mut svm, &payer, open_ix(&payer, 0, 38, 84_000_000_000, S_REF, SECS)).unwrap_err();
    assert!(err.contains("CapBreached") || err.contains("6005") || err.contains("Custom(6"), "{}", err);
    eprintln!("cap breach error: {}", err);

    // sanity: a curve that prices Above 84,000 at 90% when 15%-150% vol bounds it near [0.05, 0.55]
    let mut mid = fixture::MID;
    mid[38] = 900_000;
    let (mut svm, payer) = setup();
    init_expiry(&mut svm, &payer, mid, 1_000_000_000);
    let err = send(&mut svm, &payer, open_ix(&payer, 0, 38, 84_000_000_000, S_REF, SECS)).unwrap_err();
    eprintln!("sanity error: {}", err);
    assert!(err.contains("Custom"), "{}", err);
}

fn log_cu(label: &str, meta: &litesvm::types::TransactionMetadata) {
    let v: Vec<&str> = meta.logs.iter().filter(|l| l.contains("consumption")).map(|l| l.as_str()).collect();
    eprintln!("{label}: total {} ; checkpoints {:?}", meta.compute_units_consumed, v);
}

#[test]
fn sum_liab_worst_case_64_adds() {
    // flat 50% curve with S = s_ref = K so the listing band and the sanity band both pass at the ladder edges
    for (side, idx, k) in [(0u8, 0u8, BASE), (1u8, 63u8, BASE + 63 * STEP)] {
        let (mut svm, payer) = setup();
        init_expiry_at(&mut svm, &payer, [500_000; 64], 10_000_000_000, k);
        let meta = send(&mut svm, &payer, open_ix(&payer, side, idx, k, k, SECS)).expect("worst");
        log_cu(&format!("worst case side {side} idx {idx}"), &meta);
        let l = liab(&svm);
        let n = l.iter().filter(|v| **v > 0).count();
        assert_eq!(n, 64);
    }
}

#[test]
fn sum_liab_checkpoints() {
    let (mut svm, payer) = setup();
    init_expiry(&mut svm, &payer, fixture::MID, 1_000_000_000);
    let meta = send(&mut svm, &payer, open_ix(&payer, 0, 38, 84_000_000_000, S_REF, SECS)).unwrap();
    log_cu("above idx 38", &meta);
}

fn put_price_update(svm: &mut LiteSVM, feed: [u8; 32], level: VerificationLevel, owner: Pubkey) -> Pubkey {
    let key = Pubkey::new_unique();
    let pu = PriceUpdateV2 {
        write_authority: Pubkey::new_unique(),
        verification_level: level,
        price_message: PriceFeedMessage {
            feed_id: feed,
            price: 8_147_000_000_000,
            conf: 5_000_000_000,
            exponent: -8,
            publish_time: 1_792_137_600,
            prev_publish_time: 1_792_137_599,
            ema_price: 8_147_000_000_000,
            ema_conf: 5_000_000_000,
        },
        posted_slot: 123,
    };
    let mut data = Vec::new();
    pu.try_serialize(&mut data).unwrap();
    svm.set_account(
        key,
        solana_account::Account { lamports: 10_000_000, data, owner, executable: false, rent_epoch: 0 },
    )
    .unwrap();
    key
}

fn read_core_ix(payer: &Keypair, pu: Pubkey) -> Instruction {
    let result = Pubkey::find_program_address(&[lean_spike::constants::CORE_SEED], &lean_spike::id()).0;
    Instruction::new_with_bytes(
        lean_spike::id(),
        &lean_spike::instruction::ReadCore {}.data(),
        lean_spike::accounts::ReadCore { payer: payer.pubkey(), price_update: pu, result, system_program: system_program::ID }
            .to_account_metas(None),
    )
}

fn feed() -> [u8; 32] {
    let mut f = [0u8; 32];
    for i in 0..32 {
        f[i] = u8::from_str_radix(&BTC[2 * i..2 * i + 2], 16).unwrap();
    }
    f
}

#[test]
fn read_core_mocked_price_update() {
    let (mut svm, payer) = setup();
    let receiver = Pubkey::from_str(RECEIVER).unwrap();
    let pu = put_price_update(&mut svm, feed(), VerificationLevel::Full, receiver);
    let meta = send(&mut svm, &payer, read_core_ix(&payer, pu)).expect("read_core");
    eprintln!("CU read_core (init_if_needed, first call): {}", meta.compute_units_consumed);
    let result = Pubkey::find_program_address(&[lean_spike::constants::CORE_SEED], &lean_spike::id()).0;
    let d = svm.get_account(&result).unwrap().data;
    assert_eq!(i64::from_le_bytes(d[8..16].try_into().unwrap()), 1_792_137_600);
    assert_eq!(i64::from_le_bytes(d[16..24].try_into().unwrap()), 1_792_137_599);

    // rejects: partial, wrong feed, wrong owner
    svm.expire_blockhash();
    let p = put_price_update(&mut svm, feed(), VerificationLevel::Partial { num_signatures: 5 }, receiver);
    let e = send(&mut svm, &payer, read_core_ix(&payer, p)).unwrap_err();
    eprintln!("partial: {}", e);
    assert!(e.contains("Custom"), "{}", e);
    svm.expire_blockhash();
    let mut other = feed();
    other[0] ^= 1;
    let p = put_price_update(&mut svm, other, VerificationLevel::Full, receiver);
    let e = send(&mut svm, &payer, read_core_ix(&payer, p)).unwrap_err();
    eprintln!("wrong feed: {}", e);
    assert!(e.contains("Custom"), "{}", e);
    svm.expire_blockhash();
    let p = put_price_update(&mut svm, feed(), VerificationLevel::Full, Pubkey::new_unique());
    let e = send(&mut svm, &payer, read_core_ix(&payer, p)).unwrap_err();
    eprintln!("wrong owner: {}", e);
    assert!(e.contains("Custom") || e.contains("Owner"), "{}", e);
}

#[test]
fn math_matches_python_erfc() {
    // (f, k, sigma_bp, secs, p) with p from python math.erfc
    let v: [(u128, u128, u32, u64, f64); 5] = [
        (81470000000, 84000000000, 3700, 535680, 0.255174809398),
        (81470000000, 80000000000, 3700, 535680, 0.638133844107),
        (81470000000, 81470000000, 1500, 535680, 0.496100455993),
        (60000000000, 66000000000, 15000, 2592000, 0.331182229358),
        (100000000000, 95000000000, 2500, 21600, 1.000000000000),
    ];
    for (f, k, sb, secs, p) in v {
        let got = lean_spike::math::p_above_q32(f, k, sb, secs).unwrap() as f64 / 4294967296.0;
        eprintln!("p got {got:.9} want {p:.9}");
        assert!((got - p).abs() < 1e-5, "{got} vs {p}");
    }
}
