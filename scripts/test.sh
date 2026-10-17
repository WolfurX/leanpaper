#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$HOME/.local/share/solana/install/active_release/bin:$PATH"
idl_check() {
  python3 -I - "$1" "$2" <<'PY'
import json, sys
idl = json.load(open(sys.argv[1]))
names = [i["name"] for i in idl["instructions"]]
variants = [v["name"] for t in idl["types"] if t["name"] == "SettleMode" for v in t["type"]["variants"]]
if sys.argv[2] == "mainnet":
    assert "faucet" not in names and "record_settle_print" not in names, names
    assert "PushEarliest" not in variants, variants
else:
    assert "record_settle_print" in names, names
    assert "faucet" in names, names
    assert "PushEarliest" in variants, variants
PY
}
python3 -I vectors/gen.py --check
(cd program && anchor build --arch v0 -- --no-default-features && mkdir -p target/mainnet && cp target/deploy/leanpaper.so target/mainnet/leanpaper.so && cp target/idl/leanpaper.json target/mainnet/leanpaper.json && idl_check target/mainnet/leanpaper.json mainnet && anchor build --arch v0 && readelf -h target/deploy/leanpaper.so | grep -q 'Flags: *0x0$' && idl_check target/idl/leanpaper.json test-money && cargo test)
node --test worker/test
