#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$HOME/.local/share/solana/install/active_release/bin:$PATH"
python3 -I vectors/gen.py --check
(cd program && anchor build --arch v0 -- --no-default-features && mkdir -p target/mainnet && cp target/deploy/leanpaper.so target/mainnet/leanpaper.so && anchor build --arch v0 && readelf -h target/deploy/leanpaper.so | grep -q 'Flags: *0x0$' && cargo test)
node --test worker/test
