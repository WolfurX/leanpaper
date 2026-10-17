pub mod ntab;
pub mod curve;
pub mod caps;
pub mod supply;
pub mod fees;

pub const PPM: u64 = 1_000_000;
pub const YEAR: u64 = 31_536_000;
pub const Q_MAX_PPM: u32 = 980_000;
pub const ENVELOPE_WIDEN_PPM: u32 = 100_000;
pub const RATE_LIMIT_CAP_S: u64 = 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Above,
    Below,
}

/// The Debug names equal the result strings in vectors/*.json.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    Overflow,
    OutsideLadder,
    OutsideBand,
    EnvelopeFail,
    TicketCap,
    BucketFull,
    ExpiryCapReached,
    PoolCap,
    MidNotMonotone,
    RowOverOne,
    WOverMax,
    RateLimit,
}

pub fn ceil_div(a: u128, b: u128) -> u128 {
    a.div_ceil(b)
}

#[cfg(test)]
pub(crate) mod vectors {
    pub enum Json {
        Null,
        Bool(bool),
        Num,
        Str(String),
        Arr(Vec<Json>),
        Obj(Vec<(String, Json)>),
    }

    struct Reader<'a> {
        b: &'a [u8],
        i: usize,
    }

    impl Reader<'_> {
        fn peek(&self) -> u8 {
            *self.b.get(self.i).expect("unexpected end of json")
        }

        fn eat(&mut self, c: u8) {
            assert_eq!(self.peek(), c, "json: expected {:?} at byte {}", c as char, self.i);
            self.i += 1;
        }

        fn word(&mut self, w: &str, v: Json) -> Json {
            assert!(self.b[self.i..].starts_with(w.as_bytes()), "json: bad literal at byte {}", self.i);
            self.i += w.len();
            v
        }

        fn string(&mut self) -> String {
            self.eat(b'"');
            let start = self.i;
            while self.peek() != b'"' {
                self.i += 1;
            }
            let s = std::str::from_utf8(&self.b[start..self.i]).expect("json: utf8").to_string();
            self.i += 1;
            s
        }

        fn value(&mut self) -> Json {
            match self.peek() {
                b'n' => self.word("null", Json::Null),
                b't' => self.word("true", Json::Bool(true)),
                b'f' => self.word("false", Json::Bool(false)),
                b'"' => Json::Str(self.string()),
                b'[' => {
                    self.eat(b'[');
                    let mut items = Vec::new();
                    if self.peek() == b']' {
                        self.i += 1;
                        return Json::Arr(items);
                    }
                    loop {
                        items.push(self.value());
                        match self.peek() {
                            b',' => self.i += 1,
                            _ => break,
                        }
                    }
                    self.eat(b']');
                    Json::Arr(items)
                }
                b'{' => {
                    self.eat(b'{');
                    let mut fields = Vec::new();
                    loop {
                        let key = self.string();
                        self.eat(b':');
                        fields.push((key, self.value()));
                        match self.peek() {
                            b',' => self.i += 1,
                            _ => break,
                        }
                    }
                    self.eat(b'}');
                    Json::Obj(fields)
                }
                _ => {
                    while !matches!(self.peek(), b',' | b']' | b'}') {
                        self.i += 1;
                    }
                    Json::Num
                }
            }
        }
    }

    impl Json {
        pub fn get(&self, key: &str) -> &Json {
            match self {
                Json::Obj(fields) => &fields.iter().find(|(k, _)| k == key).unwrap_or_else(|| panic!("no key {key}")).1,
                _ => panic!("not an object"),
            }
        }

        pub fn idx(&self, i: usize) -> &Json {
            &self.arr()[i]
        }

        pub fn arr(&self) -> &[Json] {
            match self {
                Json::Arr(items) => items,
                _ => panic!("not an array"),
            }
        }

        pub fn str(&self) -> &str {
            match self {
                Json::Str(s) => s,
                _ => panic!("not a string"),
            }
        }

        pub fn bool(&self) -> bool {
            match self {
                Json::Bool(b) => *b,
                _ => panic!("not a bool"),
            }
        }

        pub fn u128(&self) -> u128 {
            self.str().parse().expect("json: integer string")
        }

        pub fn u64(&self) -> u64 {
            self.str().parse().expect("json: integer string")
        }

        pub fn u32(&self) -> u32 {
            self.str().parse().expect("json: integer string")
        }

        pub fn usize(&self) -> usize {
            self.str().parse().expect("json: integer string")
        }

        /// The 64-entry u32 arrays of curves and ladders.
        pub fn u32s64(&self) -> [u32; 64] {
            std::array::from_fn(|i| self.idx(i).u32())
        }
    }

    pub fn load(name: &str) -> Json {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../vectors/");
        let bytes = std::fs::read(format!("{path}{name}")).unwrap_or_else(|e| panic!("{name}: {e}"));
        let mut r = Reader { b: &bytes, i: 0 };
        r.value()
    }
}

#[cfg(test)]
mod tests {
    use super::vectors::load;
    use super::*;

    #[test]
    fn vectors_load_reads_the_pricing_constants() {
        let v = load("pricing.json");
        let c = v.get("constants");
        assert_eq!(c.get("q_max_ppm").u32(), Q_MAX_PPM);
        assert_eq!(c.get("envelope_widen_ppm").u32(), ENVELOPE_WIDEN_PPM);
        assert_eq!(c.get("rate_limit_cap_s").u64(), RATE_LIMIT_CAP_S);
    }
}
