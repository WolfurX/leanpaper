#![allow(dead_code)]
//! The litesvm world: the .so loaded with the admin as upgrade authority, Pyth push-account fixtures, instruction
//! builders, readers and the invariants of SPEC 5.3 that hold without settlement.
use anchor_lang::{
    prelude::{pubkey, Clock, Pubkey},
    solana_program::{
        bpf_loader_upgradeable,
        instruction::{AccountMeta, Instruction},
        system_program,
    },
    AccountDeserialize, AccountSerialize, InstructionData, ToAccountMetas,
};
use leanpaper::{Config, Expiry, Market, Params, Pool, Position, SettleMode, SpotSource, User, STATUS_OPEN};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, PriceFeedMessage, PriceUpdateV2, VerificationLevel};
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

use crate::fixtures::Curve;

pub const RECEIVER: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
pub const PYTH_PUSH_ORACLE: Pubkey = pubkey!("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
pub const BTC_FEED_HEX: &str = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
/// 2026-10-23 08:00 UTC.
pub const TS_23OCT26: i64 = 1_792_742_400;
pub const USDC: u64 = 1_000_000;
const SO: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/leanpaper.so"));
const MAINNET_SO_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/mainnet/leanpaper.so");

pub type Sent = Result<TransactionMetadata, FailedTransactionMetadata>;

pub struct World {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub vol: Keypair,
    /// The fee payer of house-paid opens.
    pub house: Keypair,
    pub owner: Keypair,
    pub usdc_mint: Pubkey,
    /// The account every builder passes as `price_update`.
    pub price_key: Pubkey,
}

pub fn feed() -> [u8; 32] {
    get_feed_id_from_hex(BTC_FEED_HEX).unwrap()
}

pub fn push_pda() -> Pubkey {
    Pubkey::find_program_address(&[&0u16.to_le_bytes(), &feed()], &PYTH_PUSH_ORACLE).0
}

pub fn config_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::CONFIG_SEED], &leanpaper::ID).0
}

pub fn pool_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::POOL_SEED], &leanpaper::ID).0
}

pub fn vault_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::VAULT_SEED], &leanpaper::ID).0
}

pub fn market_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::MARKET_SEED, leanpaper::MARKET_SYMBOL], &leanpaper::ID).0
}

pub fn usdc_mint_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::MUSDC_SEED], &leanpaper::ID).0
}

pub fn expiry_pda(ts: i64) -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::EXPIRY_SEED, market_pda().as_ref(), &ts.to_le_bytes()], &leanpaper::ID).0
}

pub fn user_pda(owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::USER_SEED, owner.as_ref()], &leanpaper::ID).0
}

pub fn position_pda(owner: &Pubkey, seq: u64) -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::POSITION_SEED, owner.as_ref(), &seq.to_le_bytes()], &leanpaper::ID).0
}

fn programdata_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::ID.as_ref()], &bpf_loader_upgradeable::ID).0
}

fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    anchor_spl::associated_token::get_associated_token_address(owner, mint)
}

/// SPEC 9 devnet defaults.
pub fn default_params() -> Params {
    Params {
        alpha_ppm: 40_000,
        beta_ppm: 100_000,
        gamma_ppm: 10_000,
        kappa_ppm: 20_000,
        p_min_ppm: 80_000,
        p_max_ppm: 920_000,
        w_max_ppm: 150_000,
        f_win_ppm: 20_000,
        c_loss_ppm: 20_000,
        cutoff_s: 21_600,
        curve_max_age_s: 90,
        rate_limit_ppm: 30_000,
        settle_grace_s: 604_800,
        faucet_cooldown_s: 86_400,
        l_star: 105_000 * USDC,
        min_stake: USDC,
        r0: 100,
        s_p: 120_000 * USDC,
        h_flat: 2_000 * USDC,
        faucet_amount: 100 * USDC,
    }
}

fn ix(data: impl InstructionData, accounts: impl ToAccountMetas) -> Instruction {
    Instruction::new_with_bytes(leanpaper::ID, &data.data(), accounts.to_account_metas(None))
}

impl World {
    /// The program loaded, `upgrade_authority` (default the admin) set on its programdata, SOL in every key, nothing
    /// initialized.
    fn empty(so: &[u8], upgrade_authority: Option<Pubkey>, usdc_mint: Pubkey) -> World {
        let mut w = World {
            svm: LiteSVM::new(),
            // Fixed keys keep the PDA bump searches, and so the CU assertions, the same on every run.
            admin: Keypair::new_from_array([1; 32]),
            vol: Keypair::new_from_array([2; 32]),
            house: Keypair::new_from_array([3; 32]),
            owner: Keypair::new_from_array([4; 32]),
            usdc_mint,
            price_key: push_pda(),
        };
        w.svm.add_program(leanpaper::ID, so).unwrap();
        // litesvm installs the programdata with no upgrade authority; `initialize` checks it.
        let mut data = w.svm.get_account(&programdata_pda()).unwrap();
        let authority = upgrade_authority.unwrap_or(w.admin.pubkey());
        data.data[12] = 1;
        data.data[13..45].copy_from_slice(authority.as_ref());
        w.svm.set_account(programdata_pda(), data).unwrap();
        for key in [w.admin.pubkey(), w.vol.pubkey(), w.house.pubkey(), w.owner.pubkey()] {
            w.svm.airdrop(&key, 100_000_000_000).unwrap();
        }
        w.set_clock(TS_23OCT26 - 526_687);
        w
    }

    pub fn fresh() -> World {
        World::empty(SO, None, usdc_mint_pda())
    }

    pub fn fresh_with_authority(authority: Pubkey) -> World {
        World::empty(SO, Some(authority), usdc_mint_pda())
    }

    /// The `--no-default-features` .so beside a raw SPL mint with the admin as mint authority; nothing initialized.
    pub fn mainnet() -> World {
        let so = std::fs::read(MAINNET_SO_PATH).expect("build the mainnet .so first (program/README.md)");
        let mint = Pubkey::new_unique();
        let mut w = World::empty(&so, None, mint);
        let mut data = vec![0u8; 82];
        data[0..4].copy_from_slice(&1u32.to_le_bytes());
        data[4..36].copy_from_slice(w.admin.pubkey().as_ref());
        data[44] = 6;
        data[45] = 1;
        let lamports = w.svm.minimum_balance_for_rent_exemption(82);
        w.svm.set_account(mint, Account { lamports, data, owner: anchor_spl::token::ID, executable: false, rent_epoch: 0 }).unwrap();
        w
    }

    /// Initialized and keyed (guardian and vol authority are `vol`), no market yet.
    pub fn without_market(seed_amount: u64, params: Params) -> World {
        let mut w = World::fresh();
        w.initialize(params, seed_amount).unwrap();
        let vol = w.vol.pubkey();
        w.set_keys(Some(vol), Some(vol), None, None).unwrap();
        w
    }

    pub fn with(seed_amount: u64, params: Params) -> World {
        let mut w = World::without_market(seed_amount, params);
        w.create_market(SpotSource::PushAccount { max_age_s: 400, max_conf_bp: 50 }, SettleMode::PushEarliest, -8, 100, 900)
            .unwrap();
        w
    }

    pub fn new() -> World {
        World::with(100_000 * USDC, default_params())
    }

    // time and prices

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn set_clock(&mut self, t: i64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.unix_timestamp = t;
        self.svm.set_sysvar(&clock);
    }

    pub fn pyth(price: i64, conf: u64, expo: i32, publish_time: i64) -> PriceUpdateV2 {
        PriceUpdateV2 {
            write_authority: Pubkey::default(),
            verification_level: VerificationLevel::Full,
            price_message: PriceFeedMessage {
                feed_id: feed(),
                price,
                conf,
                exponent: expo,
                publish_time,
                prev_publish_time: publish_time - 1,
                ema_price: price,
                ema_conf: conf,
            },
            posted_slot: 1,
        }
    }

    pub fn install_pyth(&mut self, key: Pubkey, pu: PriceUpdateV2, owner: Pubkey) {
        let mut data = Vec::new();
        pu.try_serialize(&mut data).unwrap();
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm.set_account(key, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
    }

    pub fn push_spot(&mut self, price: i64, conf: u64, expo: i32, publish_time: i64) {
        self.install_pyth(push_pda(), World::pyth(price, conf, expo, publish_time), RECEIVER);
    }

    // sending

    /// Signs with `signers[0]` as the fee payer. The blockhash expires first so identical sends are not deduplicated.
    pub fn send(&mut self, ix: Instruction, signers: &[&Keypair]) -> Sent {
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(&[ix], Some(&signers[0].pubkey()), &blockhash);
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        self.svm.send_transaction(tx)
    }

    // token accounts

    pub fn write_token_account(&mut self, addr: Pubkey, mint: Pubkey, owner: Pubkey, amount: u64) {
        let mut data = vec![0u8; 165];
        data[0..32].copy_from_slice(mint.as_ref());
        data[32..64].copy_from_slice(owner.as_ref());
        data[64..72].copy_from_slice(&amount.to_le_bytes());
        data[108] = 1;
        let lamports = self.svm.minimum_balance_for_rent_exemption(165);
        self.svm
            .set_account(addr, Account { lamports, data, owner: anchor_spl::token::ID, executable: false, rent_epoch: 0 })
            .unwrap();
    }

    /// The owner's USDC ATA holding `amount`.
    pub fn fund_usdc(&mut self, owner: &Pubkey, amount: u64) -> Pubkey {
        let addr = ata(owner, &self.usdc_mint);
        self.write_token_account(addr, self.usdc_mint, *owner, amount);
        addr
    }

    pub fn token_amount(&self, addr: &Pubkey) -> u64 {
        let data = self.svm.get_account(addr).unwrap().data;
        u64::from_le_bytes(data[64..72].try_into().unwrap())
    }

    pub fn vault_amount(&self) -> u64 {
        self.token_amount(&vault_pda())
    }

    // readers

    fn read<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        T::try_deserialize(&mut self.svm.get_account(key).unwrap().data.as_slice()).unwrap()
    }

    pub fn config(&self) -> Config {
        self.read(&config_pda())
    }

    pub fn pool(&self) -> Pool {
        self.read(&pool_pda())
    }

    pub fn market(&self) -> Market {
        self.read(&market_pda())
    }

    pub fn user(&self, owner: &Pubkey) -> User {
        self.read(&user_pda(owner))
    }

    pub fn position(&self, owner: &Pubkey, seq: u64) -> Position {
        self.read(&position_pda(owner, seq))
    }

    pub fn expiry(&self, ts: i64) -> Expiry {
        let data = self.svm.get_account(&expiry_pda(ts)).unwrap().data;
        bytemuck::pod_read_unaligned(&data[8..8 + core::mem::size_of::<Expiry>()])
    }

    /// Writes `Pool.total_minted`, which only the token passes of M2 pass 3 will move.
    pub fn set_total_minted(&mut self, n: u128) {
        let mut pool = self.pool();
        pool.total_minted = n;
        let mut account = self.svm.get_account(&pool_pda()).unwrap();
        account.data.clear();
        pool.try_serialize(&mut account.data).unwrap();
        self.svm.set_account(pool_pda(), account).unwrap();
    }

    // instructions

    pub fn initialize(&mut self, params: Params, seed_amount: u64) -> Sent {
        let accounts = leanpaper::accounts::Initialize {
            authority: self.admin.pubkey(),
            program: leanpaper::ID,
            program_data: programdata_pda(),
            config: config_pda(),
            pool: pool_pda(),
            usdc_mint: self.usdc_mint,
            vault: vault_pda(),
            token_program: anchor_spl::token::ID,
            system_program: system_program::ID,
        };
        let ix = ix(leanpaper::instruction::Initialize { params, seed_amount }, accounts);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    pub fn set_params_by(&mut self, signer: &Keypair, params: Params) -> Sent {
        let accounts = leanpaper::accounts::SetParams { admin: signer.pubkey(), config: config_pda(), pool: pool_pda() };
        self.send(ix(leanpaper::instruction::SetParams { params }, accounts), &[signer])
    }

    pub fn set_params(&mut self, params: Params) -> Sent {
        let admin = self.admin.insecure_clone();
        self.set_params_by(&admin, params)
    }

    pub fn set_keys(
        &mut self,
        guardian: Option<Pubkey>,
        vol_authority: Option<Pubkey>,
        dev_wallet: Option<Pubkey>,
        treasury: Option<Pubkey>,
    ) -> Sent {
        let accounts = leanpaper::accounts::SetKeys {
            admin: self.admin.pubkey(),
            config: config_pda(),
            usdc_mint: self.usdc_mint,
            dev_wallet,
            treasury,
        };
        let ix = ix(leanpaper::instruction::SetKeys { guardian, vol_authority }, accounts);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    pub fn propose_admin(&mut self, new_admin: Pubkey) -> Sent {
        let accounts = leanpaper::accounts::AdminConfig { admin: self.admin.pubkey(), config: config_pda() };
        let admin = self.admin.insecure_clone();
        self.send(ix(leanpaper::instruction::ProposeAdmin { new_admin }, accounts), &[&admin])
    }

    pub fn accept_admin(&mut self, signer: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::AcceptAdmin { pending_admin: signer.pubkey(), config: config_pda() };
        self.send(ix(leanpaper::instruction::AcceptAdmin {}, accounts), &[signer])
    }

    pub fn pause_open(&mut self, signer: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::PauseOpen { signer: signer.pubkey(), config: config_pda() };
        self.send(ix(leanpaper::instruction::PauseOpen {}, accounts), &[signer])
    }

    pub fn unpause_open(&mut self, signer: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::AdminConfig { admin: signer.pubkey(), config: config_pda() };
        self.send(ix(leanpaper::instruction::UnpauseOpen {}, accounts), &[signer])
    }

    pub fn create_market(
        &mut self,
        spot_source: SpotSource,
        settle_mode: SettleMode,
        expo: i32,
        settle_max_conf_bp: u32,
        settle_window_s: u32,
    ) -> Sent {
        let accounts = leanpaper::accounts::CreateMarket {
            admin: self.admin.pubkey(),
            config: config_pda(),
            market: market_pda(),
            system_program: system_program::ID,
        };
        let data = leanpaper::instruction::CreateMarket {
            spot_source,
            settle_mode,
            core_feed_id: feed(),
            lazer_feed_id: 1,
            expo,
            settle_max_conf_bp,
            settle_window_s,
        };
        let admin = self.admin.insecure_clone();
        self.send(ix(data, accounts), &[&admin])
    }

    pub fn create_expiry_by(&mut self, signer: &Keypair, ts: i64, base: u64, step: u64) -> Sent {
        let accounts = leanpaper::accounts::CreateExpiry {
            vol_authority: signer.pubkey(),
            config: config_pda(),
            market: market_pda(),
            price_update: self.price_key,
            pool: pool_pda(),
            expiry: expiry_pda(ts),
            system_program: system_program::ID,
        };
        self.send(ix(leanpaper::instruction::CreateExpiry { ts, base, step }, accounts), &[signer])
    }

    pub fn create_expiry(&mut self, ts: i64, base: u64, step: u64) -> Sent {
        let vol = self.vol.insecure_clone();
        self.create_expiry_by(&vol, ts, base, step)
    }

    pub fn post_curve_by(&mut self, signer: &Keypair, ts: i64, mid: [u32; 64], w: [u32; 64], s_ref: u64) -> Sent {
        let accounts = leanpaper::accounts::PostCurve {
            vol_authority: signer.pubkey(),
            config: config_pda(),
            market: market_pda(),
            price_update: self.price_key,
            expiry: expiry_pda(ts),
        };
        self.send(ix(leanpaper::instruction::PostCurve { mid, w, s_ref }, accounts), &[signer])
    }

    pub fn post_curve(&mut self, ts: i64, mid: [u32; 64], w: [u32; 64], s_ref: u64) -> Sent {
        let vol = self.vol.insecure_clone();
        self.post_curve_by(&vol, ts, mid, w, s_ref)
    }

    pub fn set_odds_paused_by(&mut self, signer: &Keypair, ts: i64, flag: bool) -> Sent {
        let accounts = leanpaper::accounts::SetOddsPaused {
            vol_authority: signer.pubkey(),
            config: config_pda(),
            expiry: expiry_pda(ts),
        };
        self.send(ix(leanpaper::instruction::SetOddsPaused { flag }, accounts), &[signer])
    }

    pub fn set_odds_paused(&mut self, ts: i64, flag: bool) -> Sent {
        let vol = self.vol.insecure_clone();
        self.set_odds_paused_by(&vol, ts, flag)
    }

    /// Opens for `owner`; `rent_payer` is the fee payer and pays the User and Position rent.
    #[allow(clippy::too_many_arguments)]
    pub fn open_as(
        &mut self,
        rent_payer: &Keypair,
        owner: &Keypair,
        ts: i64,
        side: u8,
        strike_idx: u8,
        stake: u64,
        min_payout: u64,
    ) -> Sent {
        let seq = self.svm.get_account(&user_pda(&owner.pubkey())).map_or(0, |_| self.user(&owner.pubkey()).next_seq);
        let accounts = leanpaper::accounts::OpenPosition {
            rent_payer: rent_payer.pubkey(),
            owner: owner.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            market: market_pda(),
            expiry: expiry_pda(ts),
            price_update: self.price_key,
            user: user_pda(&owner.pubkey()),
            position: position_pda(&owner.pubkey(), seq),
            usdc_mint: self.usdc_mint,
            owner_usdc: ata(&owner.pubkey(), &self.usdc_mint),
            vault: vault_pda(),
            token_program: anchor_spl::token::ID,
            system_program: system_program::ID,
        };
        let ix = ix(leanpaper::instruction::OpenPosition { side, strike_idx, stake, min_payout }, accounts);
        if rent_payer.pubkey() == owner.pubkey() {
            self.send(ix, &[rent_payer])
        } else {
            self.send(ix, &[rent_payer, owner])
        }
    }

    /// A house-paid open by `owner`.
    pub fn open(&mut self, owner: &Keypair, ts: i64, side: u8, strike_idx: u8, stake: u64, min_payout: u64) -> Sent {
        let house = self.house.insecure_clone();
        self.open_as(&house, owner, ts, side, strike_idx, stake, min_payout)
    }

    pub fn deposit_lp(&mut self, depositor: &Keypair, amount: u64) -> Sent {
        let accounts = leanpaper::accounts::DepositLp {
            depositor: depositor.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            usdc_mint: self.usdc_mint,
            vault: vault_pda(),
            depositor_usdc: ata(&depositor.pubkey(), &self.usdc_mint),
            token_program: anchor_spl::token::ID,
        };
        self.send(ix(leanpaper::instruction::DepositLp { amount }, accounts), &[depositor])
    }

    pub fn withdraw_lp_to(&mut self, destination: Pubkey, amount: u64, expiries: &[Pubkey]) -> Sent {
        let accounts = leanpaper::accounts::WithdrawLp {
            admin: self.admin.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            market: market_pda(),
            usdc_mint: self.usdc_mint,
            vault: vault_pda(),
            treasury: destination,
            token_program: anchor_spl::token::ID,
        };
        let mut ix = ix(leanpaper::instruction::WithdrawLp { amount }, accounts);
        ix.accounts.extend(expiries.iter().map(|key| AccountMeta::new_readonly(*key, false)));
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    /// Withdraws to `Config.treasury`.
    pub fn withdraw_lp(&mut self, amount: u64, expiries: &[Pubkey]) -> Sent {
        let treasury = self.config().treasury;
        self.withdraw_lp_to(treasury, amount, expiries)
    }

    // invariants

    /// I1, I2, I3 and the settlement-free part of I5 (SPEC 5.3), over the status-Open expiries at `tss`.
    pub fn check_invariants(&self, tss: &[i64]) {
        let pool = self.pool();
        let owed_out = pool.e as u128
            + pool.premiums_open as u128
            + pool.unclaimed as u128
            + pool.staker_pool as u128
            + pool.dev_accrued as u128;
        assert!(self.vault_amount() as u128 >= owed_out, "I1: vault {} < {}", self.vault_amount(), owed_out);

        let mut sum_exposure = 0u128;
        for ts in tss {
            let e = self.expiry(*ts);
            sum_exposure += e.exposure as u128;
            for i in 0..65 {
                let ls = (e.premiums - e.win_stake[i]) as u128;
                let carve = (e.c_loss_ppm as u128 * ls).div_ceil(1_000_000);
                assert!(
                    e.liab[i] as u128 + carve <= e.premiums as u128 + e.exposure as u128,
                    "I3: liab[{i}] {} + carve {carve} > premiums {} + exposure {}",
                    e.liab[i],
                    e.premiums,
                    e.exposure
                );
                assert!(e.win_stake[i] <= e.premiums, "I3: win_stake[{i}] over premiums");
                assert!(e.win_basis[i] <= e.total_basis, "I3: win_basis[{i}] over total_basis");
            }
            assert_eq!(e.status, STATUS_OPEN, "I5: status moved with no settlement");
            assert_eq!(
                (e.settle_price, e.settle_publish_time, e.i_star, e.record_publish_time),
                (0, 0, 0, 0),
                "I5: settle or record fields written"
            );
        }
        assert_eq!(pool.r as u128, sum_exposure, "I2: r != sum of exposure");
        assert!(pool.r <= pool.e, "I2: r {} > e {}", pool.r, pool.e);
    }

    // scenarios

    /// An unposted expiry of `c` at `ts`, spot at `c.s` with 10 bp of conf, then Config moved to f_win 100,000 and
    /// c_loss 0 so Config differs from the Expiry snapshot; the owner holds 1e9 USDC.
    pub fn scenario_unposted(c: &Curve, ts: i64, seed_amount: u64, params: Params) -> World {
        let mut w = World::with(seed_amount, params);
        w.set_clock(ts - c.tau_s);
        let now = w.now();
        w.push_spot(c.s as i64, c.s * 10 / 10_000, -8, now);
        w.create_expiry(ts, c.base_u, c.step_u).unwrap();
        w.set_params(Params { f_win_ppm: 100_000, c_loss_ppm: 0, ..params }).unwrap();
        let owner = w.owner.pubkey();
        w.fund_usdc(&owner, 1_000_000_000 * USDC);
        w
    }

    pub fn scenario(c: &Curve, ts: i64) -> World {
        let mut w = World::scenario_unposted(c, ts, 10_000_000 * USDC, scenario_params(c));
        w.post_curve(ts, c.mid, c.w, c.s_ref).unwrap();
        w
    }
}

/// Caps wide enough that only the test under way binds, fee terms of the curve.
pub fn scenario_params(c: &Curve) -> Params {
    Params {
        gamma_ppm: 50_000,
        kappa_ppm: 50_000,
        alpha_ppm: 100_000,
        beta_ppm: 250_000,
        l_star: 100_000_000 * USDC,
        f_win_ppm: c.f_win_ppm,
        c_loss_ppm: c.c_loss_ppm,
        ..default_params()
    }
}

/// The failure's logs must carry `Error Code: {name}.`.
pub fn expect_err(res: Sent, name: &str) {
    let err = match res {
        Ok(meta) => panic!("expected {name}, the send succeeded:\n{}", meta.pretty_logs()),
        Err(err) => err,
    };
    let want = format!("Error Code: {name}.");
    assert!(err.meta.logs.iter().any(|l| l.contains(&want)), "expected {name}, got {:?}\n{}", err.err, err.meta.pretty_logs());
}
