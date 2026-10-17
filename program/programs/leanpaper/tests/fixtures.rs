#![allow(dead_code)]
//! The Python vectors of vectors/*.json as typed values. Every expected number in the litesvm tests comes from here.
use serde_json::Value;

pub fn load(name: &str) -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../vectors/");
    let bytes = std::fs::read(format!("{path}{name}")).unwrap_or_else(|e| panic!("{name}: {e}"));
    serde_json::from_slice(&bytes).unwrap_or_else(|e| panic!("{name}: {e}"))
}

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_else(|| panic!("not an integer string: {v}"))
}

pub fn u64(v: &Value) -> u64 {
    text(v).parse().unwrap()
}

pub fn u32(v: &Value) -> u32 {
    text(v).parse().unwrap()
}

pub fn u128(v: &Value) -> u128 {
    text(v).parse().unwrap()
}

pub fn i64(v: &Value) -> i64 {
    text(v).parse().unwrap()
}

pub fn b(v: &Value) -> bool {
    v.as_bool().unwrap()
}

pub fn u32s64(v: &Value) -> [u32; 64] {
    let items = v.as_array().unwrap();
    assert_eq!(items.len(), 64);
    std::array::from_fn(|i| u32(&items[i]))
}

pub fn u64s(v: &Value) -> Vec<u64> {
    v.as_array().unwrap().iter().map(u64).collect()
}

#[derive(Clone)]
pub struct Curve {
    pub s: u64,
    pub s_ref: u64,
    pub base_u: u64,
    pub step_u: u64,
    pub tau_s: i64,
    pub f_win_ppm: u32,
    pub c_loss_ppm: u32,
    pub mid: [u32; 64],
    pub w: [u32; 64],
    pub max_age_s: u32,
}

pub fn curves() -> Vec<Curve> {
    let v = load("pricing.json");
    v["curves"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| Curve {
            s: u64(&c["S"]),
            s_ref: u64(&c["s_ref"]),
            base_u: u64(&c["base_u"]),
            step_u: u64(&c["step_u"]),
            tau_s: i64(&c["tau_s"]),
            f_win_ppm: u32(&c["f_win_ppm"]),
            c_loss_ppm: u32(&c["c_loss_ppm"]),
            mid: u32s64(&c["mid"]),
            w: u32s64(&c["w"]),
            max_age_s: u32(&c["max_age_s"]),
        })
        .collect()
}

/// The expected values are zero when `result` is not `ok`.
#[derive(Clone)]
pub struct Ticket {
    pub curve: usize,
    /// 0 Above, 1 Below.
    pub side: u8,
    pub j: u8,
    pub stake: u64,
    pub result: String,
    pub y: u64,
    pub net: u64,
    pub b: u64,
    pub q: u32,
    pub p_mid: u32,
    pub p_side: u32,
    pub w: u32,
    pub lo: u32,
    pub hi: u32,
}

pub fn tickets() -> Vec<Ticket> {
    let v = load("pricing.json");
    let items = v["tickets"].as_array().unwrap();
    assert_eq!(items.len(), 10_000);
    items
        .iter()
        .map(|t| {
            let ok = t["result"] == "ok";
            let n64 = |k: &str| if ok { u64(&t[k]) } else { 0 };
            let n32 = |k: &str| if ok { u32(&t[k]) } else { 0 };
            Ticket {
                curve: t["curve"].as_str().unwrap().parse().unwrap(),
                side: if t["side"] == "Above" { 0 } else { 1 },
                j: t["j"].as_str().unwrap().parse().unwrap(),
                stake: u64(&t["stake"]),
                result: t["result"].as_str().unwrap().to_string(),
                y: n64("Y"),
                net: n64("net"),
                b: n64("b"),
                q: n32("q"),
                p_mid: n32("p_mid"),
                p_side: n32("p_side"),
                w: n32("w"),
                lo: n32("lo"),
                hi: n32("hi"),
            }
        })
        .collect()
}

/// `(p_min_ppm, p_max_ppm)`.
pub fn params() -> (u32, u32) {
    let v = load("pricing.json");
    (u32(&v["params"]["p_min_ppm"]), u32(&v["params"]["p_max_ppm"]))
}

/// `(q_max_ppm, rate_limit_cap_s)`.
pub fn constants() -> (u32, u64) {
    let v = load("pricing.json");
    (u32(&v["constants"]["q_max_ppm"]), u64(&v["constants"]["rate_limit_cap_s"]))
}

/// `(name, expected, mid, w)` of the post_curve static-bound rows.
pub fn post_curve_bounds() -> Vec<(String, String, [u32; 64], [u32; 64])> {
    let v = load("pricing.json");
    v["post_curve"]["bounds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            (
                r["name"].as_str().unwrap().to_string(),
                r["expected"].as_str().unwrap().to_string(),
                u32s64(&r["mid"]),
                u32s64(&r["w"]),
            )
        })
        .collect()
}

pub fn w_max_ppm() -> u32 {
    u32(&load("pricing.json")["post_curve"]["w_max_ppm"])
}

/// `(mid_old, mid_new, w, [(elapsed_s, admitted)])` of the [C 20] stale-curve vector.
pub fn stale() -> ([u32; 64], [u32; 64], [u32; 64], Vec<(i64, bool)>) {
    let v = load("pricing.json");
    let s = &v["post_curve"]["stale"];
    let cases = s["cases"].as_array().unwrap().iter().map(|c| (i64(&c["elapsed_s"]), b(&c["admitted"]))).collect();
    (u32s64(&s["mid_old"]), u32s64(&s["mid_new"]), u32s64(&s["w"]), cases)
}

/// `(a0, a1, f, out)` of pricing.json lerp[0], the falling segment at f = 32,768.
pub fn lerp_vector_0() -> (u32, u32, u32, u32) {
    let v = load("pricing.json");
    let l = &v["lerp"][0];
    (u32(&l["a0"]), u32(&l["a1"]), u32(&l["f"]), u32(&l["out"]))
}

/// `(s_u, secs, [(k_u, lo, hi)], (example index, p_mid))` of the [C 8] envelope rows and the stolen-key line.
pub fn envelope_examples() -> (u64, i64, Vec<(u64, u32, u32)>, (usize, u32)) {
    let v = load("pricing.json");
    let e = &v["envelope_examples"];
    let rows = e["rows"].as_array().unwrap().iter().map(|r| (u64(&r["k_u"]), u32(&r["lo"]), u32(&r["hi"]))).collect();
    let stolen = (e["stolen_key"]["example"].as_str().unwrap().parse().unwrap(), u32(&e["stolen_key"]["p_mid"]));
    (u64(&e["s_u"]), i64(&e["secs"]), rows, stolen)
}

/// `(base_usd, step_usd, mid, w)` of the 18OCT26 keeper clamp rows of [C 17].
pub fn clamp_18oct26() -> (u64, u64, [u32; 64], [u32; 64]) {
    let v = load("ladder.json");
    let c = &v["clamp_18oct26"];
    let rows = c["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 64);
    (
        u64(&c["base_usd"]),
        u64(&c["step_usd"]),
        std::array::from_fn(|i| u32(&rows[i]["mid"])),
        std::array::from_fn(|i| u32(&rows[i]["w"])),
    )
}
