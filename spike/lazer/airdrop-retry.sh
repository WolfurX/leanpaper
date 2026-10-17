#!/bin/zsh
export PATH="/home/rizki/.local/share/solana/install/active_release/bin:$PATH"
K=/home/rizki/projects/leanpaper/spike/keys/lazer.json
for i in $(seq 1 40); do
  b=$(solana balance -u devnet -k $K 2>/dev/null | awk '{print $1}')
  if [ "${b:-0}" != "0" ]; then echo "funded $b"; exit 0; fi
  for a in 1 0.5 0.2; do solana airdrop $a -u devnet -k $K >/dev/null 2>&1 && break; done
  sleep 45
done
echo gave-up
