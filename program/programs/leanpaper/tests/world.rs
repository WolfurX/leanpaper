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
    AccountDeserialize, AccountSerialize, AnchorDeserialize, Discriminator, InstructionData, ToAccountMetas,
};
use byteorder::LE;
use leanpaper::{
    events::Claimed, Config, Expiry, Market, Params, Pool, Position, SettleMode, SpotSource, Stake, User, OUTCOME_LOST,
    OUTCOME_VOID, OUTCOME_WON, STATUS_OPEN, STATUS_SETTLED, STATUS_VOIDED,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use pyth_lazer_protocol::{
    message::SolanaMessage,
    payload::{PayloadData, PayloadFeedData, PayloadPropertyValue},
    time::TimestampUs,
    ChannelId, Price, PriceFeedId,
};
use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, PriceFeedMessage, PriceUpdateV2, VerificationLevel};
use serde_json::Value;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use std::collections::BTreeMap;

use crate::fixtures::{self, Curve};

pub const RECEIVER: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/// Where the Hermes (HermesUnique) price update fixtures live; any receiver-owned key, fixed so CU stays stable.
pub const HERMES_KEY: Pubkey = Pubkey::new_from_array([5; 32]);
pub const PYTH_PUSH_ORACLE: Pubkey = pubkey!("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
pub const BTC_FEED_HEX: &str = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
/// 2026-10-23 08:00 UTC.
pub const TS_23OCT26: i64 = 1_792_742_400;
pub const USDC: u64 = 1_000_000;
const SO: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/leanpaper.so"));
const MAINNET_SO_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/mainnet/leanpaper.so");
/// The mainnet Lazer program, dumped as is.
const LAZER_SO: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/lazer.so"));
/// The mainnet Lazer storage account with trusted-signer slot 0 replaced by `lazer_signer()` (program/README.md).
const LAZER_STORAGE_BYTES: &[u8] =
    include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/lazer-storage.bin"));
const LAZER_TREASURY_OFFSET: usize = 40;
/// The Lazer window of every Lazer test market.
pub const LAZER_WINDOW_S: u32 = 5;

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

pub fn lean_mint_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::LEAN_SEED], &leanpaper::ID).0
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

pub fn stake_pda(owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::STAKE_SEED, owner.as_ref()], &leanpaper::ID).0
}

fn programdata_pda() -> Pubkey {
    Pubkey::find_program_address(&[leanpaper::ID.as_ref()], &bpf_loader_upgradeable::ID).0
}

pub fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    anchor_spl::associated_token::get_associated_token_address(owner, mint)
}

/// The owner's LEAN ATA, which derives from the Token-2022 program id.
pub fn lean_ata(owner: &Pubkey) -> Pubkey {
    anchor_spl::associated_token::get_associated_token_address_with_program_id(
        owner,
        &lean_mint_pda(),
        &anchor_spl::token_2022::ID,
    )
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

/// The key the fixture storage trusts in slot 0.
pub fn lazer_signer() -> Keypair {
    Keypair::new_from_array([6; 32])
}

/// `storage.treasury` of the fixture, the account the Lazer program credits its fee to.
pub fn lazer_treasury() -> Pubkey {
    Pubkey::new_from_array(LAZER_STORAGE_BYTES[LAZER_TREASURY_OFFSET..LAZER_TREASURY_OFFSET + 32].try_into().unwrap())
}

/// A Lazer message for feed `feed_id` signed by `signer`, encoded by the protocol crate: price, publisher count,
/// exponent and confidence of SPEC 1.3. Price 0 encodes as a zero mantissa.
pub fn lazer_message(signer: &Keypair, feed_id: u32, price: i64, expo: i16, timestamp_us: u64) -> Vec<u8> {
    let data = PayloadData {
        timestamp_us: TimestampUs::from_micros(timestamp_us),
        channel_id: ChannelId::FIXED_RATE_200,
        feeds: vec![PayloadFeedData {
            feed_id: PriceFeedId(feed_id),
            properties: vec![
                PayloadPropertyValue::Price(Price::from_mantissa(price).ok()),
                PayloadPropertyValue::PublisherCount(3),
                PayloadPropertyValue::Exponent(expo),
                PayloadPropertyValue::Confidence(Price::from_mantissa(price / 10_000).ok()),
            ],
        }],
    };
    let mut payload = Vec::new();
    data.serialize::<LE>(&mut payload).unwrap();
    let signature = *signer.sign_message(&payload).as_array();
    let mut out = Vec::new();
    SolanaMessage { payload, signature, public_key: signer.pubkey().to_bytes() }.serialize(&mut out).unwrap();
    out
}

/// An ed25519 precompile instruction verifying `message` (a `SolanaMessage`) found at `message_offset` of the data
/// of instruction `ix_index`; signature, key and payload are all read from there.
pub fn ed25519_ix(ix_index: u16, message_offset: u16, message: &[u8]) -> Instruction {
    let sig_off = message_offset + 4;
    let pk_off = sig_off + 64;
    let data_off = pk_off + 34;
    let size = u16::from_le_bytes([message[100], message[101]]);
    let mut data = vec![1, 0];
    for field in [sig_off, ix_index, pk_off, ix_index, data_off, size, ix_index] {
        data.extend_from_slice(&field.to_le_bytes());
    }
    Instruction { program_id: leanpaper::ED25519_PROGRAM, accounts: vec![], data }
}

/// `ix` preceded by the ed25519 instruction for the `message` that ends its data, as SPEC 1.3 lays out a Lazer send.
pub fn with_signature(ix: Instruction, message: &[u8]) -> [Instruction; 2] {
    let offset = (ix.data.len() - message.len()) as u16;
    [ed25519_ix(1, offset, message), ix]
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
        w.svm
            .set_account(
                mint,
                Account { lamports, data, owner: anchor_spl::token::ID, executable: false, rent_epoch: 0 },
            )
            .unwrap();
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
        World::with_mode(seed_amount, params, SettleMode::PushEarliest)
    }

    pub fn with_mode(seed_amount: u64, params: Params, mode: SettleMode) -> World {
        let mut w = World::without_market(seed_amount, params);
        w.create_market(
            SpotSource::PushAccount { max_age_s: 400, max_conf_bp: 50 },
            mode,
            -8,
            100,
            900,
        )
        .unwrap();
        w
    }

    pub fn new() -> World {
        World::with(100_000 * USDC, default_params())
    }

    /// A `Lazer` market beside the dumped Lazer program and the patched storage; the treasury holds 1 SOL so the
    /// one-lamport fee lands on a rent-exempt account.
    pub fn lazer(seed_amount: u64, params: Params) -> World {
        let mut w = World::without_market(seed_amount, params);
        w.create_market(SpotSource::Lazer { window_s: LAZER_WINDOW_S }, SettleMode::PushEarliest, -8, 100, 900)
            .unwrap();
        w.svm.add_program(leanpaper::LAZER_PROGRAM, LAZER_SO).unwrap();
        let slot0 = &LAZER_STORAGE_BYTES[81..113];
        assert_eq!(slot0, lazer_signer().pubkey().as_ref(), "fixture slot 0 is the test signer");
        let lamports = w.svm.minimum_balance_for_rent_exemption(LAZER_STORAGE_BYTES.len());
        let storage = Account {
            lamports,
            data: LAZER_STORAGE_BYTES.to_vec(),
            owner: leanpaper::LAZER_PROGRAM,
            executable: false,
            rent_epoch: 0,
        };
        w.svm.set_account(leanpaper::LAZER_STORAGE, storage).unwrap();
        w.svm.airdrop(&lazer_treasury(), 1_000_000_000).unwrap();
        w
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
        World::pyth_unique(price, conf, expo, publish_time, publish_time - 1)
    }

    pub fn pyth_unique(price: i64, conf: u64, expo: i32, publish_time: i64, prev_publish_time: i64) -> PriceUpdateV2 {
        PriceUpdateV2 {
            write_authority: Pubkey::default(),
            verification_level: VerificationLevel::Full,
            price_message: PriceFeedMessage {
                feed_id: feed(),
                price,
                conf,
                exponent: expo,
                publish_time,
                prev_publish_time,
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
        self.send_ixs(&[ix], signers)
    }

    /// `send` for a transaction of several instructions.
    pub fn send_ixs(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Sent {
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(ixs, Some(&signers[0].pubkey()), &blockhash);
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
            .set_account(
                addr,
                Account { lamports, data, owner: anchor_spl::token::ID, executable: false, rent_epoch: 0 },
            )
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

    /// The balance of the owner's USDC ATA, 0 while it does not exist.
    pub fn usdc_balance(&self, owner: &Pubkey) -> u64 {
        let addr = ata(owner, &self.usdc_mint);
        self.svm.get_account(&addr).map_or(0, |_| self.token_amount(&addr))
    }

    /// The balance of the owner's LEAN ATA, 0 while it does not exist.
    pub fn lean_balance(&self, owner: &Pubkey) -> u64 {
        let addr = lean_ata(owner);
        self.svm.get_account(&addr).map_or(0, |_| self.token_amount(&addr))
    }

    /// `supply` of a mint account of either token program.
    pub fn mint_supply(&self, mint: &Pubkey) -> u64 {
        let data = self.svm.get_account(mint).unwrap().data;
        u64::from_le_bytes(data[36..44].try_into().unwrap())
    }

    pub fn write_mint_supply(&mut self, mint: &Pubkey, supply: u64) {
        let mut account = self.svm.get_account(mint).unwrap();
        account.data[36..44].copy_from_slice(&supply.to_le_bytes());
        self.svm.set_account(*mint, account).unwrap();
    }

    /// The owner's LEAN ATA as a 174-byte Token-2022 account (ImmutableOwner and NonTransferableAccount, SPEC 5.1)
    /// holding `amount`; the mint supply and `Pool.total_minted` move by the difference so I8 stays true.
    pub fn fund_lean(&mut self, owner: &Pubkey, amount: u64) -> Pubkey {
        let addr = lean_ata(owner);
        let before = self.lean_balance(owner);
        let mut data = vec![0u8; 174];
        data[0..32].copy_from_slice(lean_mint_pda().as_ref());
        data[32..64].copy_from_slice(owner.as_ref());
        data[64..72].copy_from_slice(&amount.to_le_bytes());
        data[108] = 1;
        data[165] = 2;
        data[166..170].copy_from_slice(&[7, 0, 0, 0]);
        data[170..174].copy_from_slice(&[13, 0, 0, 0]);
        let lamports = self.svm.minimum_balance_for_rent_exemption(174);
        let account = Account { lamports, data, owner: anchor_spl::token_2022::ID, executable: false, rent_epoch: 0 };
        self.svm.set_account(addr, account).unwrap();
        let supply = self.mint_supply(&lean_mint_pda()) - before + amount;
        self.write_mint_supply(&lean_mint_pda(), supply);
        let mut pool = self.pool();
        pool.total_minted = pool.total_minted - before as u128 + amount as u128;
        self.write_pool(&pool);
        addr
    }

    /// Removes the account, as a close does.
    pub fn close_account(&mut self, key: Pubkey) {
        let gone = Account { lamports: 0, data: vec![], owner: system_program::ID, executable: false, rent_epoch: 0 };
        self.svm.set_account(key, gone).unwrap();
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

    pub fn stake_account(&self, owner: &Pubkey) -> Stake {
        self.read(&stake_pda(owner))
    }

    pub fn expiry(&self, ts: i64) -> Expiry {
        let data = self.svm.get_account(&expiry_pda(ts)).unwrap().data;
        bytemuck::pod_read_unaligned(&data[8..8 + core::mem::size_of::<Expiry>()])
    }

    /// Writes `Pool.total_minted` alone: it forges the first mint for the immutability test and leaves I8's supply
    /// equation false.
    pub fn set_total_minted(&mut self, n: u128) {
        let mut pool = self.pool();
        pool.total_minted = n;
        self.write_pool(&pool);
    }

    pub fn write_pool(&mut self, pool: &Pool) {
        let mut account = self.svm.get_account(&pool_pda()).unwrap();
        account.data.clear();
        pool.try_serialize(&mut account.data).unwrap();
        self.svm.set_account(pool_pda(), account).unwrap();
    }

    /// Writes the whole Position account at its PDA: a forged position for a claim.
    pub fn write_position(&mut self, p: &Position) {
        let mut data = Vec::new();
        p.try_serialize(&mut data).unwrap();
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        let account = Account { lamports, data, owner: leanpaper::ID, executable: false, rent_epoch: 0 };
        self.svm.set_account(position_pda(&p.owner, p.seq), account).unwrap();
    }

    /// Writes the whole Expiry account at `ts`: a forged one or a rewrite of an existing one.
    pub fn write_expiry(&mut self, ts: i64, e: &Expiry) {
        let mut data = Expiry::DISCRIMINATOR.to_vec();
        data.extend_from_slice(bytemuck::bytes_of(e));
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        let account = Account { lamports, data, owner: leanpaper::ID, executable: false, rent_epoch: 0 };
        self.svm.set_account(expiry_pda(ts), account).unwrap();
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
            token_mint: lean_mint_pda(),
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
            system_program: system_program::ID,
        };
        let ix = ix(leanpaper::instruction::Initialize { params, seed_amount }, accounts);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    pub fn set_params_by(&mut self, signer: &Keypair, params: Params) -> Sent {
        let accounts = leanpaper::accounts::SetParams {
            admin: signer.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
        };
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
            price_update: Some(self.price_key),
            lazer_program: None,
            lazer_storage: None,
            lazer_treasury: None,
            instructions_sysvar: None,
            pool: pool_pda(),
            expiry: expiry_pda(ts),
            system_program: system_program::ID,
        };
        let data = leanpaper::instruction::CreateExpiry { ts, base, step, lazer_message: vec![] };
        self.send(ix(data, accounts), &[signer])
    }

    pub fn create_expiry(&mut self, ts: i64, base: u64, step: u64) -> Sent {
        let vol = self.vol.insecure_clone();
        self.create_expiry_by(&vol, ts, base, step)
    }

    /// `create_expiry` on a Lazer market: the vol authority signs and carries `message` as the last argument.
    pub fn create_expiry_lazer(&mut self, ts: i64, base: u64, step: u64, message: Vec<u8>) -> Sent {
        let accounts = leanpaper::accounts::CreateExpiry {
            vol_authority: self.vol.pubkey(),
            config: config_pda(),
            market: market_pda(),
            price_update: None,
            lazer_program: Some(leanpaper::LAZER_PROGRAM),
            lazer_storage: Some(leanpaper::LAZER_STORAGE),
            lazer_treasury: Some(lazer_treasury()),
            instructions_sysvar: Some(leanpaper::INSTRUCTIONS_SYSVAR),
            pool: pool_pda(),
            expiry: expiry_pda(ts),
            system_program: system_program::ID,
        };
        let data = leanpaper::instruction::CreateExpiry { ts, base, step, lazer_message: message.clone() };
        let vol = self.vol.insecure_clone();
        self.send_ixs(&with_signature(ix(data, accounts), &message), &[&vol])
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
            price_update: Some(self.price_key),
            lazer_program: None,
            lazer_storage: None,
            lazer_treasury: None,
            instructions_sysvar: None,
            user: user_pda(&owner.pubkey()),
            position: position_pda(&owner.pubkey(), seq),
            usdc_mint: self.usdc_mint,
            owner_usdc: ata(&owner.pubkey(), &self.usdc_mint),
            vault: vault_pda(),
            token_program: anchor_spl::token::ID,
            system_program: system_program::ID,
        };
        let data = leanpaper::instruction::OpenPosition { side, strike_idx, stake, min_payout, lazer_message: vec![] };
        let ix = ix(data, accounts);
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

    /// The open of a Lazer market: the Lazer accounts instead of the push account, `message` as the last argument.
    #[allow(clippy::too_many_arguments)]
    pub fn open_lazer_ix(
        &self,
        rent_payer: Pubkey,
        owner: &Pubkey,
        ts: i64,
        side: u8,
        strike_idx: u8,
        stake: u64,
        min_payout: u64,
        message: Vec<u8>,
    ) -> Instruction {
        let seq = self.svm.get_account(&user_pda(owner)).map_or(0, |_| self.user(owner).next_seq);
        let accounts = leanpaper::accounts::OpenPosition {
            rent_payer,
            owner: *owner,
            config: config_pda(),
            pool: pool_pda(),
            market: market_pda(),
            expiry: expiry_pda(ts),
            price_update: None,
            lazer_program: Some(leanpaper::LAZER_PROGRAM),
            lazer_storage: Some(leanpaper::LAZER_STORAGE),
            lazer_treasury: Some(lazer_treasury()),
            instructions_sysvar: Some(leanpaper::INSTRUCTIONS_SYSVAR),
            user: user_pda(owner),
            position: position_pda(owner, seq),
            usdc_mint: self.usdc_mint,
            owner_usdc: ata(owner, &self.usdc_mint),
            vault: vault_pda(),
            token_program: anchor_spl::token::ID,
            system_program: system_program::ID,
        };
        let data = leanpaper::instruction::OpenPosition { side, strike_idx, stake, min_payout, lazer_message: message };
        ix(data, accounts)
    }

    /// A house-paid Lazer open by `owner`, the ed25519 instruction first.
    #[allow(clippy::too_many_arguments)]
    pub fn open_lazer(
        &mut self,
        owner: &Keypair,
        ts: i64,
        side: u8,
        strike_idx: u8,
        stake: u64,
        min_payout: u64,
        message: Vec<u8>,
    ) -> Sent {
        let house = self.house.insecure_clone();
        let owner_key = owner.pubkey();
        let ix =
            self.open_lazer_ix(house.pubkey(), &owner_key, ts, side, strike_idx, stake, min_payout, message.clone());
        self.send_ixs(&with_signature(ix, &message), &[&house, owner])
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

    // settlement, claim and close; the house pays the fee of each

    pub fn record_settle_print(&mut self, ts: i64) -> Sent {
        let accounts = leanpaper::accounts::RecordSettlePrint {
            market: market_pda(),
            expiry: expiry_pda(ts),
            price_update: self.price_key,
        };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::RecordSettlePrint {}, accounts), &[&house])
    }

    pub fn settle_expiry(&mut self, ts: i64) -> Sent {
        let accounts = leanpaper::accounts::SettleExpiry {
            config: config_pda(),
            pool: pool_pda(),
            market: market_pda(),
            expiry: expiry_pda(ts),
            price_update: self.price_key,
        };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::SettleExpiry {}, accounts), &[&house])
    }

    pub fn void_expiry(&mut self, ts: i64) -> Sent {
        let accounts =
            leanpaper::accounts::VoidExpiry { pool: pool_pda(), market: market_pda(), expiry: expiry_pda(ts) };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::VoidExpiry {}, accounts), &[&house])
    }

    pub fn close_expiry(&mut self, ts: i64) -> Sent {
        let accounts = leanpaper::accounts::CloseExpiry {
            config: config_pda(),
            pool: pool_pda(),
            vol_authority: self.config().vol_authority,
            expiry: expiry_pda(ts),
        };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::CloseExpiry {}, accounts), &[&house])
    }

    /// The claim of `owner`'s position `seq`, the accounts read from the Position; `rent_payer` signs and pays any ATA.
    pub fn claim_ix(
        &self,
        rent_payer: Pubkey,
        owner: &Pubkey,
        seq: u64,
        owner_usdc: Option<Pubkey>,
        owner_lean: Option<Pubkey>,
    ) -> Instruction {
        let position = self.position(owner, seq);
        let accounts = leanpaper::accounts::Claim {
            rent_payer,
            config: config_pda(),
            pool: pool_pda(),
            vault: vault_pda(),
            usdc_mint: self.usdc_mint,
            token_mint: lean_mint_pda(),
            expiry: position.expiry,
            position: position_pda(owner, seq),
            position_rent_payer: position.rent_payer,
            owner: *owner,
            owner_usdc,
            owner_lean,
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        };
        ix(leanpaper::instruction::Claim {}, accounts)
    }

    /// A claim paid out to the owner's USDC ATA.
    pub fn claim(&mut self, payer: &Keypair, owner: &Pubkey, seq: u64) -> Sent {
        let ix = self.claim_ix(payer.pubkey(), owner, seq, Some(ata(owner, &self.usdc_mint)), None);
        self.send(ix, &[payer])
    }

    /// A claim of a lost position, minted to the owner's LEAN ATA.
    pub fn claim_lost(&mut self, payer: &Keypair, owner: &Pubkey, seq: u64) -> Sent {
        let ix = self.claim_ix(payer.pubkey(), owner, seq, None, Some(lean_ata(owner)));
        self.send(ix, &[payer])
    }

    // staking, the dev sweep and the faucet; each takes the fee payer, who also pays any account it creates

    fn send_signed(&mut self, ix: Instruction, payer: &Keypair, owner: &Keypair) -> Sent {
        if payer.pubkey() == owner.pubkey() {
            self.send(ix, &[payer])
        } else {
            self.send(ix, &[payer, owner])
        }
    }

    pub fn faucet(&mut self, payer: &Keypair, owner: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::Faucet {
            rent_payer: payer.pubkey(),
            owner: owner.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            usdc_mint: self.usdc_mint,
            user: user_pda(&owner.pubkey()),
            owner_usdc: ata(&owner.pubkey(), &self.usdc_mint),
            token_program: anchor_spl::token::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        };
        self.send_signed(ix(leanpaper::instruction::Faucet {}, accounts), payer, owner)
    }

    pub fn stake(&mut self, payer: &Keypair, owner: &Keypair, amount: u64) -> Sent {
        let accounts = leanpaper::accounts::StakeTokens {
            rent_payer: payer.pubkey(),
            owner: owner.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            token_mint: lean_mint_pda(),
            stake: stake_pda(&owner.pubkey()),
            owner_lean: lean_ata(&owner.pubkey()),
            token_2022_program: anchor_spl::token_2022::ID,
            system_program: system_program::ID,
        };
        self.send_signed(ix(leanpaper::instruction::Stake { amount }, accounts), payer, owner)
    }

    pub fn unstake(&mut self, payer: &Keypair, owner: &Keypair, amount: u64) -> Sent {
        let accounts = leanpaper::accounts::UnstakeTokens {
            rent_payer: payer.pubkey(),
            owner: owner.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            token_mint: lean_mint_pda(),
            stake: stake_pda(&owner.pubkey()),
            owner_lean: lean_ata(&owner.pubkey()),
            token_2022_program: anchor_spl::token_2022::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        };
        self.send_signed(ix(leanpaper::instruction::Unstake { amount }, accounts), payer, owner)
    }

    pub fn claim_rewards(&mut self, payer: &Keypair, owner: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::ClaimRewards {
            rent_payer: payer.pubkey(),
            owner: owner.pubkey(),
            config: config_pda(),
            pool: pool_pda(),
            usdc_mint: self.usdc_mint,
            vault: vault_pda(),
            stake: stake_pda(&owner.pubkey()),
            owner_usdc: ata(&owner.pubkey(), &self.usdc_mint),
            token_program: anchor_spl::token::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        };
        self.send_signed(ix(leanpaper::instruction::ClaimRewards {}, accounts), payer, owner)
    }

    /// The house pays the fee; the Stake rent goes to `Stake.rent_payer`.
    pub fn close_stake(&mut self, owner: &Keypair) -> Sent {
        let accounts = leanpaper::accounts::CloseStake {
            owner: owner.pubkey(),
            stake: stake_pda(&owner.pubkey()),
            stake_rent_payer: self.stake_account(&owner.pubkey()).rent_payer,
        };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::CloseStake {}, accounts), &[&house, owner])
    }

    pub fn sweep_dev_to(&mut self, dev_wallet: Pubkey) -> Sent {
        let accounts = leanpaper::accounts::SweepDev {
            config: config_pda(),
            pool: pool_pda(),
            usdc_mint: self.usdc_mint,
            vault: vault_pda(),
            dev_wallet,
            token_program: anchor_spl::token::ID,
        };
        let house = self.house.insecure_clone();
        self.send(ix(leanpaper::instruction::SweepDev {}, accounts), &[&house])
    }

    /// Sweeps to `Config.dev_wallet`.
    pub fn sweep_dev(&mut self) -> Sent {
        let dev_wallet = self.config().dev_wallet;
        self.sweep_dev_to(dev_wallet)
    }

    /// An open expiry at `ts` that settles from its recorded print with no positions, and the pool counters for it.
    pub fn add_expiry(&mut self, e: &Expiry) {
        self.write_expiry(e.ts, e);
        let mut pool = self.pool();
        pool.n_open_expiries += 1;
        pool.n_live_expiries += 1;
        self.write_pool(&pool);
    }

    /// Settles the forged expiry at `ts` through the real instruction: the clock past the window, a print in the push
    /// account (the Accounts struct reads it in both modes; `PushEarliest` ignores its content).
    pub fn settle_forged(&mut self, ts: i64) -> Sent {
        self.set_clock(ts + 900);
        self.push_spot(65_000 * 100_000_000, 0, -8, ts + 900);
        self.settle_expiry(ts)
    }

    /// Pays `amount` of dividend to the stakers through SPEC 2.3's sweep: the LP deposit lifts the pool above `l_star`
    /// and an empty forged expiry settles. The world must sit at `l_star` (seeded with it) so that `amount` is all of
    /// the sweep.
    pub fn distribute(&mut self, amount: u64) {
        let vol = self.vol.insecure_clone();
        self.fund_usdc(&vol.pubkey(), amount);
        self.deposit_lp(&vol, amount).unwrap();
        let ts = TS_23OCT26 + 86_400 * self.pool().n_open_expiries as i64;
        self.add_expiry(&settleable_expiry(ts));
        self.settle_forged(ts).unwrap();
    }

    // invariants

    /// I1, I2, I3, I5, I8 and I13's `unclaimed == sum owed` (SPEC 5.3), over every existing expiry at `tss`.
    pub fn check_invariants(&self, tss: &[i64]) {
        let pool = self.pool();
        let params = self.config().params;
        let cap = params.r0 as u128 * (params.h_flat as u128 + params.s_p as u128);
        assert!(pool.total_minted <= cap, "I8: total_minted {} over the cap {cap}", pool.total_minted);
        let supply = self.mint_supply(&lean_mint_pda()) as u128;
        assert_eq!(supply + pool.staked_total, pool.total_minted, "I8: supply + staked_total != total_minted");
        let owed_out = pool.e as u128
            + pool.premiums_open as u128
            + pool.unclaimed as u128
            + pool.staker_pool as u128
            + pool.dev_accrued as u128;
        assert!(self.vault_amount() as u128 >= owed_out, "I1: vault {} < {}", self.vault_amount(), owed_out);

        let (mut sum_exposure, mut sum_owed) = (0u128, 0u128);
        for ts in tss {
            let e = self.expiry(*ts);
            if e.status != STATUS_OPEN {
                sum_owed += e.owed as u128;
                assert!(e.rate_e <= params.r0 << 32, "I8: rate_e {} over r0 << 32", e.rate_e);
                continue;
            }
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
            assert_eq!(
                (e.settle_price, e.settle_publish_time, e.i_star, e.owed),
                (0, 0, 0, 0),
                "I5: settle fields written on an Open expiry"
            );
        }
        assert_eq!(pool.r as u128, sum_exposure, "I2: r != sum of exposure");
        assert!(pool.r <= pool.e, "I2: r {} > e {}", pool.r, pool.e);
        assert_eq!(pool.unclaimed as u128, sum_owed, "I13: unclaimed != sum owed");
    }

    /// I10 (SPEC 4.6): over the Stakes of `owners` that exist, `acc_snapshot <= acc` and the pool holds at least what
    /// they have claimable (`pending` plus the unsynced share) and the carry.
    pub fn check_stakes(&self, owners: &[Pubkey]) {
        let pool = self.pool();
        let mut sum = 0u128;
        for owner in owners {
            if self.svm.get_account(&stake_pda(owner)).is_none() {
                continue;
            }
            let s = self.stake_account(owner);
            assert!(s.acc_snapshot <= pool.acc_reward_per_token, "I10: acc_snapshot over acc");
            let delta = pool.acc_reward_per_token - s.acc_snapshot;
            let unsynced = s.amount.checked_mul(delta).expect("I10: product") >> 64;
            sum += s.pending as u128 + unsynced;
        }
        assert!(
            pool.staker_pool as u128 >= sum + pool.staker_carry as u128,
            "I10: staker_pool {} < claimable {sum} + carry {}",
            pool.staker_pool,
            pool.staker_carry
        );
    }

    /// I13: the final expiry at `ts` owes at least what its unclaimed positions `seqs` of `owner` are paid. A win pays
    /// `Y - ceil(f_win x (Y - stake) / 1e6)` and wins by the SPEC 1.2 rule; a void refunds the stake.
    pub fn check_owed(&self, ts: i64, owner: &Pubkey, seqs: &[u64]) {
        let e = self.expiry(ts);
        if e.status == STATUS_OPEN {
            return;
        }
        let mut sum = 0u128;
        for seq in seqs {
            let p = self.position(owner, *seq);
            let wins = if p.side == 0 { e.i_star > p.strike_idx } else { e.i_star <= p.strike_idx };
            sum += if e.status == STATUS_VOIDED {
                p.stake as u128
            } else if wins {
                let fee = (e.f_win_ppm as u128 * p.payout.saturating_sub(p.stake) as u128).div_ceil(1_000_000);
                p.payout as u128 - fee
            } else {
                0
            };
        }
        assert!(e.owed as u128 >= sum, "I13: owed {} < the unclaimed positions' {sum}", e.owed);
    }

    // scenarios

    /// An unposted expiry of `c` at `ts`, spot at `c.s` with 10 bp of conf, then Config moved to f_win 100,000 and
    /// c_loss 0 so Config differs from the Expiry snapshot; the owner holds 1e9 USDC.
    pub fn scenario_unposted(c: &Curve, ts: i64, seed_amount: u64, params: Params) -> World {
        World::scenario_unposted_mode(c, ts, seed_amount, params, SettleMode::PushEarliest)
    }

    pub fn scenario_unposted_mode(c: &Curve, ts: i64, seed_amount: u64, params: Params, mode: SettleMode) -> World {
        let mut w = World::with_mode(seed_amount, params, mode);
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

/// A zeroed open Expiry at `ts` with a recorded print on its ladder, so `settle_expiry` settles it in PushEarliest.
pub fn settleable_expiry(ts: i64) -> Expiry {
    let mut e: Expiry = bytemuck::Zeroable::zeroed();
    e.ts = ts;
    e.base = 65_000 * 100_000_000;
    e.step = 500 * 100_000_000;
    e.market = market_pda();
    e.status = STATUS_OPEN;
    e.settle_grace_s = 604_800;
    e.record_price = e.base as i64;
    e.record_conf = 0;
    e.record_publish_time = ts;
    e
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

/// The failure's logs must carry a line containing `needle`.
pub fn expect_log(res: Sent, needle: &str) {
    let err = match res {
        Ok(meta) => panic!("expected {needle}, the send succeeded:\n{}", meta.pretty_logs()),
        Err(err) => err,
    };
    assert!(
        err.meta.logs.iter().any(|l| l.contains(needle)),
        "expected {needle}, got {:?}\n{}",
        err.err,
        err.meta.pretty_logs()
    );
}

/// The failure's logs must carry `Error Code: {name}.`.
pub fn expect_err(res: Sent, name: &str) {
    expect_log(res, &format!("Error Code: {name}."));
}

/// A flow of vectors/settle.json run against the program: the world is built from the flow's curve and params, then
/// each op is sent and every number the vector carries is asserted.
pub struct Replay {
    pub w: World,
    /// The timestamps of the expiries that exist (created and not closed).
    pub expiries: Vec<i64>,
    /// The seqs of the owner's positions not yet claimed, per expiry.
    pub unclaimed: BTreeMap<i64, Vec<u64>>,
    /// The most compute units one send of each op kind used.
    pub cu: BTreeMap<String, u64>,
    /// `h` and `acc_reward_per_token` after the last op: both only grow.
    pub h_last: u128,
    pub acc_last: u128,
    /// Per settled expiry: `minted_e`, `B_e`, the sum of the `mint_i` claimed so far and the number of losers claimed.
    pub minted: BTreeMap<i64, (u128, u64, u128, u64)>,
}

fn n(v: &Value) -> u64 {
    fixtures::u64(v)
}

fn assert_pool(w: &World, want: &Value, ctx: &str) {
    let p = w.pool();
    let got = [p.e, p.r, p.e_ref, p.premiums_open, p.unclaimed, p.staker_pool, p.dev_accrued];
    let keys = ["e", "r", "e_ref", "premiums_open", "unclaimed", "staker_pool", "dev_accrued"];
    for (key, got) in keys.iter().zip(got) {
        assert_eq!(got, n(&want[*key]), "{ctx}: pool.{key}");
    }
}

/// Every `Claimed` event in a transaction's logs, in order.
pub fn claimed_events(meta: &TransactionMetadata) -> Vec<Claimed> {
    use anchor_lang::__private::base64::{engine::general_purpose::STANDARD, Engine};
    let lines = meta.logs.iter().filter_map(|l| l.strip_prefix("Program data: "));
    lines
        .map(|line| {
            let data = STANDARD.decode(line).unwrap();
            assert_eq!(data[..8], Claimed::DISCRIMINATOR[..], "the event is a Claimed");
            Claimed::deserialize(&mut &data[8..]).unwrap()
        })
        .collect()
}

/// The one `Claimed` event of a claim's logs.
fn claimed_event(meta: &TransactionMetadata) -> Claimed {
    let mut events = claimed_events(meta);
    assert_eq!(events.len(), 1, "one event per claim\n{}", meta.pretty_logs());
    events.remove(0)
}

/// `mints` is the Python mint log of `flow` (vectors/stake.json `flows`), keyed by op index.
pub fn replay(flow: &Value, mints: &Value, mut after: impl FnMut(&Replay)) -> Replay {
    let c = fixtures::curves()[n(&flow["curve"]) as usize].clone();
    let p = &flow["params"];
    let params = Params {
        alpha_ppm: fixtures::u32(&p["alpha_ppm"]),
        beta_ppm: fixtures::u32(&p["beta_ppm"]),
        gamma_ppm: fixtures::u32(&p["gamma_ppm"]),
        kappa_ppm: fixtures::u32(&p["kappa_ppm"]),
        l_star: n(&p["l_star"]),
        f_win_ppm: c.f_win_ppm,
        c_loss_ppm: c.c_loss_ppm,
        ..default_params()
    };
    let mode = match flow["mode"].as_str().unwrap() {
        "HermesUnique" => SettleMode::HermesUnique,
        "PushEarliest" => SettleMode::PushEarliest,
        other => panic!("unknown mode {other}"),
    };
    let ts0 = fixtures::i64(&flow["ts"]);
    let mut w = World::with_mode(n(&flow["seed"]), params, mode);
    w.set_clock(ts0 - c.tau_s);
    let now = w.now();
    w.push_spot(c.s as i64, c.s * 10 / 10_000, -8, now);
    let (owner, house) = (w.owner.insecure_clone(), w.house.insecure_clone());
    w.fund_usdc(&owner.pubkey(), 1_000_000_000 * USDC);
    let treasury = w.fund_usdc(&Pubkey::new_unique(), 0);
    w.set_keys(None, None, None, Some(treasury)).unwrap();
    let mut r = Replay {
        w,
        expiries: Vec::new(),
        unclaimed: BTreeMap::new(),
        cu: BTreeMap::new(),
        h_last: 0,
        acc_last: 0,
        minted: BTreeMap::new(),
    };

    for (idx, op) in flow["ops"].as_array().unwrap().iter().enumerate() {
        let kind = op["op"].as_str().unwrap();
        let ctx = format!("op {idx} {op}");
        let ts = op.get("k").map_or(0, |k| ts0 + n(k) as i64 * 86_400);
        let note = |r: &mut Replay, meta: &TransactionMetadata| {
            let cu = r.cu.entry(kind.to_string()).or_default();
            *cu = (*cu).max(meta.compute_units_consumed);
        };
        match kind {
            "create_expiry" => {
                r.w.create_expiry(ts, c.base_u, c.step_u).unwrap();
                r.expiries.push(ts);
                let pool = r.w.pool();
                assert_eq!(
                    (pool.n_open_expiries as u64, pool.n_live_expiries as u64),
                    (n(&op["n_open"]), n(&op["n_live"])),
                    "{ctx}"
                );
            }
            "post_curve" => {
                r.w.post_curve(ts, c.mid, c.w, c.s_ref).unwrap();
            }
            "set_params" => {
                let live = r.w.config().params;
                let params = Params {
                    f_win_ppm: fixtures::u32(&op["f_win_ppm"]),
                    c_loss_ppm: fixtures::u32(&op["c_loss_ppm"]),
                    settle_grace_s: fixtures::u32(&op["settle_grace_s"]),
                    ..live
                };
                r.w.set_params(params).unwrap();
            }
            "deposit" => {
                r.w.deposit_lp(&owner, n(&op["amount"])).unwrap();
                assert_eq!((r.w.pool().e, r.w.pool().e_ref), (n(&op["e"]), n(&op["e_ref"])), "{ctx}");
            }
            "withdraw" => {
                let live: Vec<Pubkey> = r
                    .expiries
                    .iter()
                    .filter(|ts| r.w.expiry(**ts).status == STATUS_OPEN)
                    .map(|ts| expiry_pda(*ts))
                    .collect();
                r.w.withdraw_lp(n(&op["amount"]), &live).unwrap();
                assert_eq!((r.w.pool().e, r.w.pool().e_ref), (n(&op["e"]), n(&op["e_ref"])), "{ctx}");
            }
            "open" => {
                let side = if op["side"] == "Above" { 0 } else { 1 };
                let (j, stake) = (n(&op["j"]) as u8, n(&op["stake"]));
                let e_before = r.w.pool().e;
                if op["result"] == "ok" {
                    let res = r.w.open(&owner, ts, side, j, stake, n(&op["net"]));
                    let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                    note(&mut r, &meta);
                    let seq = n(&op["seq"]);
                    let pos = r.w.position(&owner.pubkey(), seq);
                    assert_eq!((pos.payout, pos.basis, pos.stake), (n(&op["y"]), n(&op["b"]), stake), "{ctx}");
                    assert_eq!(r.w.expiry(ts).exposure, n(&op["exposure_after"]), "{ctx}");
                    assert_eq!(r.w.pool().r, n(&op["r"]), "{ctx}");
                    r.unclaimed.entry(ts).or_default().push(seq);
                } else {
                    expect_err(r.w.open(&owner, ts, side, j, stake, 0), op["result"].as_str().unwrap());
                }
                assert_eq!(r.w.pool().e, e_before, "I11: open moved e, {ctx}");
            }
            "clock" => r.w.set_clock(fixtures::i64(&op["t"])),
            "record" => {
                r.w.push_spot(fixtures::i64(&op["price"]), n(&op["conf"]), -8, fixtures::i64(&op["publish_time"]));
                let res = r.w.record_settle_print(ts);
                if op["result"] == "ok" {
                    let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                    note(&mut r, &meta);
                    let e = r.w.expiry(ts);
                    let got = (e.record_price, e.record_conf, e.record_publish_time);
                    let want = (fixtures::i64(&op["price"]), n(&op["conf"]), fixtures::i64(&op["publish_time"]));
                    assert_eq!(got, want, "{ctx}");
                } else {
                    expect_err(res, op["result"].as_str().unwrap());
                }
            }
            "settle" => {
                if mode == SettleMode::HermesUnique {
                    let print = World::pyth_unique(
                        fixtures::i64(&op["price"]),
                        n(&op["conf"]),
                        -8,
                        fixtures::i64(&op["publish_time"]),
                        fixtures::i64(&op["prev_publish_time"]),
                    );
                    r.w.install_pyth(HERMES_KEY, print, RECEIVER);
                    r.w.price_key = HERMES_KEY;
                }
                let res = r.w.settle_expiry(ts);
                r.w.price_key = push_pda();
                let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                note(&mut r, &meta);
                let e = r.w.expiry(ts);
                if op["status"] == "Settled" {
                    assert_eq!(e.status, STATUS_SETTLED, "{ctx}");
                    let i = n(&op["i_star"]) as usize;
                    assert_eq!(e.i_star as usize, i, "{ctx}");
                    assert_eq!((e.liab[i], e.win_stake[i]), (n(&op["W"]), n(&op["WS"])), "{ctx}");
                    assert_eq!((e.fee_win, e.carve), (n(&op["fee_win"]), n(&op["carve"])), "{ctx}");
                    let log = &mints[idx.to_string().as_str()];
                    assert_eq!(e.rate_e, n(&log["rate_e"]), "{ctx}: rate_e");
                    r.minted.insert(ts, (fixtures::u128(&log["minted_e"]), n(&log["B_e"]), 0, 0));
                } else {
                    assert_eq!(e.status, STATUS_VOIDED, "{ctx}");
                }
                assert_eq!(e.owed, n(&op["owed"]), "{ctx}");
                assert_pool(&r.w, &op["pool"], &ctx);
            }
            "void" => {
                let res = r.w.void_expiry(ts);
                let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                note(&mut r, &meta);
                let e = r.w.expiry(ts);
                assert_eq!((e.status, e.owed), (STATUS_VOIDED, n(&op["owed"])), "{ctx}");
                assert_pool(&r.w, &op["pool"], &ctx);
            }
            "claim" => {
                let seq = n(&op["seq"]);
                let amount = n(&op["amount"]);
                let (balance, e_before) = (r.w.usdc_balance(&owner.pubkey()), r.w.pool().e);
                let lean_before = r.w.lean_balance(&owner.pubkey());
                let res = if op["outcome"] == "Lost" {
                    r.w.claim_lost(&house, &owner.pubkey(), seq)
                } else {
                    r.w.claim(&house, &owner.pubkey(), seq)
                };
                let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                note(&mut r, &meta);
                assert_eq!(r.w.usdc_balance(&owner.pubkey()), balance + amount, "{ctx}");
                assert_eq!(r.w.expiry(ts).owed, n(&op["owed"]), "{ctx}");
                assert_eq!(r.w.pool().unclaimed, n(&op["unclaimed"]), "{ctx}");
                assert_eq!(r.w.pool().e, e_before, "I11: claim moved e, {ctx}");
                assert!(r.w.svm.get_account(&position_pda(&owner.pubkey(), seq)).is_none(), "{ctx}: Position open");
                let code = match op["outcome"].as_str().unwrap() {
                    "Won" => OUTCOME_WON,
                    "Lost" => OUTCOME_LOST,
                    _ => OUTCOME_VOID,
                };
                let ev = claimed_event(&meta);
                assert_eq!((ev.owner, ev.expiry, ev.seq), (owner.pubkey(), expiry_pda(ts), seq), "{ctx}");
                assert_eq!((ev.outcome, ev.amount), (code, amount), "{ctx}");
                let minted = r.w.lean_balance(&owner.pubkey()) - lean_before;
                assert_eq!(ev.mint, minted as u128, "{ctx}: minted != event");
                if code == OUTCOME_LOST {
                    assert_eq!(ev.mint, fixtures::u128(&mints[idx.to_string().as_str()]["mint"]), "{ctx}: mint_i");
                    let entry = r.minted.get_mut(&ts).unwrap();
                    entry.2 += ev.mint;
                    entry.3 += 1;
                } else {
                    assert_eq!(ev.mint, 0, "{ctx}: only a loss mints");
                }
                assert_eq!(ev.position, position_pda(&owner.pubkey(), seq), "{ctx}");
                r.unclaimed.get_mut(&ts).unwrap().retain(|s| *s != seq);
            }
            "close" => {
                let e_before = r.w.pool().e;
                let res = r.w.close_expiry(ts);
                let meta = res.unwrap_or_else(|e| panic!("{ctx}: {:?}\n{}", e.err, e.meta.pretty_logs()));
                note(&mut r, &meta);
                assert_eq!(r.w.pool().e, e_before + n(&op["residual"]), "{ctx}");
                assert_pool(&r.w, &op["pool"], &ctx);
                assert!(r.w.svm.get_account(&expiry_pda(ts)).is_none(), "{ctx}: Expiry open");
                if let Some((minted_e, b_e, sum_mint, n_losers)) = r.minted.remove(&ts) {
                    // SPEC 4.3: the floors lose under a base unit per loser and `rate_e` under `B_e / 2^32`.
                    let floor_loss = n_losers as u128 + (b_e as u128).div_ceil(1 << 32);
                    assert!(minted_e.saturating_sub(floor_loss) <= sum_mint && sum_mint <= minted_e, "{ctx}: I8 bound");
                }
                r.expiries.retain(|t| *t != ts);
                r.unclaimed.remove(&ts);
            }
            other => panic!("unknown op {other}"),
        }
        let pool = r.w.pool();
        assert!(pool.h >= r.h_last, "I8: h fell, {ctx}");
        assert!(pool.acc_reward_per_token >= r.acc_last, "I10: acc fell, {ctx}");
        (r.h_last, r.acc_last) = (pool.h, pool.acc_reward_per_token);
        r.w.check_stakes(&[]);
        after(&r);
    }

    let f = &flow["final"];
    let pool = r.w.pool();
    let got = [pool.e, pool.r, pool.e_ref, pool.premiums_open, pool.unclaimed, pool.staker_pool, pool.staker_carry];
    let keys = ["e", "r", "e_ref", "premiums_open", "unclaimed", "staker_pool", "staker_carry"];
    for (key, got) in keys.iter().zip(got) {
        assert_eq!(got, n(&f[*key]), "final pool.{key}");
    }
    assert_eq!(pool.dev_accrued, n(&f["dev_accrued"]), "final pool.dev_accrued");
    assert_eq!((pool.n_open_expiries as u64, pool.n_live_expiries as u64), (n(&f["n_open"]), n(&f["n_live"])));
    assert_eq!(r.w.vault_amount(), n(&f["vault"]), "final vault");
    assert_eq!(r.w.usdc_balance(&owner.pubkey()), n(&f["owner_usdc"]), "final owner_usdc");
    r
}
