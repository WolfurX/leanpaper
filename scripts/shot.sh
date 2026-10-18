#!/bin/sh
# M5's screenshots and ui-craft gates (SPEC 7.11, 8 M5): every 7.2 and 7.5 state at 390, 1280 and 320 through
# bin/brave-shot against the dev server and its fixtures, then the bin/brave-eval measurements and the pre-flight
# greps, each gate printed as `check | got | expected | ok`. Exits non-zero when any gate fails.
# usage: sh scripts/shot.sh (OUT=dir writes the PNGs elsewhere than app/shots)
set -u
cd "$(dirname "$0")/.." || exit 1
OUT=${OUT:-app/shots}
mkdir -p "$OUT"
B=/home/rizki/wiki/bin
U=http://127.0.0.1:5199
# The fixture param, assembled from two parts so this file passes its own grep.
D=data
W=worst
WORST="$D=$W"

(cd app && exec node_modules/.bin/vite --port 5199 --strictPort --host 127.0.0.1 >/dev/null 2>&1) &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
trap 'exit 130' INT TERM
up=0
for _ in $(seq 1 60); do
  if curl -s -o /dev/null "$U/"; then up=1; break; fi
  sleep 0.5
done
[ "$up" -eq 1 ] || { echo "dev server did not start"; exit 1; }

fails=0
gate() { # name got expected ok(0|1)
  if [ "$4" -eq 1 ]; then st=ok; else st=FAIL; fails=$((fails + 1)); fi
  echo "$1 | $2 | $3 | $st"
}
le() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a <= b) }' && echo 1 || echo 0; }
ge() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a >= b) }' && echo 1 || echo 0; }

# ---- shots, one at a time: brave-shot picks a random CDP port, and parallel runs can collide and hang ----
want=0
shot() { # name path width [eval] [wait]
  name=$1 path=$2 width=$3 js=${4:-} ms=${5:-1200}
  if [ -n "$js" ]; then
    timeout 60 "$B/brave-shot" "$U$path" "$OUT/$name-$width.png" "${width}x844" "$ms" "--eval=$js" >/dev/null 2>&1
  else
    timeout 60 "$B/brave-shot" "$U$path" "$OUT/$name-$width.png" "${width}x844" "$ms" >/dev/null 2>&1
  fi
  want=$((want + 1))
}

ids=$(python3 -I -c 'import json; print(" ".join(json.load(open("app/fixtures/live.json"))["position"]))')
wid=$(python3 -I -c 'import json; print(next(iter(json.load(open("app/fixtures/worst.json"))["position"])))')
rm -f "$OUT"/*.png
for w in 390 1280 320; do
  for s in live spotstale stale keeper paused closed offband overmax nowallet loading empty; do shot "bet-$s" "/?$D=$s" "$w"; done
  shot bet-nofixture / "$w" "" 5000
  for s in live empty; do shot "positions-$s" "/positions?$D=$s" "$w"; done
  shot positions-worst "/positions?$WORST" "$w" "" 2500
  shot positions-worst50 "/positions?${WORST}50" "$w" "" 2500
  for s in live empty; do shot "stake-$s" "/stake?$D=$s" "$w"; done
  shot how-live "/how?$D=live" "$w"
  shot how-worst "/how?$WORST" "$w"
  for id in $ids; do shot "position-$id" "/p/$id?$D=live" "$w"; done
  shot worst-position "/p/$wid?$WORST" "$w"
done
click() { echo "document.querySelector(\"$1\").click()"; }
shot sheet-strike "/?$D=live" 390 "$(click '[aria-label^=Strike]')"
shot sheet-date "/?$D=live" 390 "$(click '[aria-label^=Date]')"
shot sheet-amount "/?$D=live" 390 "$(click '[aria-label^=Amount]')"
shot sheet-confirm "/?$D=live" 390 "$(click '.bottom .btn')"
shot sheet-info "/?$D=live" 390 "$(click '[aria-label^=How]')"
shot sheet-wallet "/?$D=live" 390 "$(click '[aria-label=Wallet]')"
shot sheet-overmax "/?$D=overmax" 390 "$(click '[aria-label^=Amount]')"
shot sheet-confirm "/?$D=live" 1280 "$(click '.bottom .btn')"
got=$(ls "$OUT"/*.png 2>/dev/null | wc -l | tr -d ' ')
gate "PNGs written to $OUT" "$got" "$want" "$([ "$got" -eq "$want" ] && echo 1 || echo 0)"

# ---- measurements ----
ev() { timeout 60 "$B/brave-eval" "$U$1" "$2" "$3" "${4:-1500}" 2>/dev/null | tr -d '"'; }

FONT='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const s=[];const g=()=>document.querySelectorAll("input,textarea,select").forEach(e=>s.push(parseFloat(getComputedStyle(e).fontSize)));for(const q of ["[aria-label^=Strike]","[aria-label^=Date]","[aria-label^=Amount]",".bottom .btn"]){document.querySelector(q).click();await w(500);g();document.querySelector("dialog[open]")?.close();await w(300)}g();return s.length+" "+Math.min(...s)})()'
r=$(ev "/?$D=live" 360x780 "$FONT")
gate "font-size of inputs and selects, / with the strike, date, amount and confirm sheets, 360 (count min)" "$r" ">= 16" "$(ge "${r#* }" 16)"
r=$(ev "/stake?$D=live" 360x780 '(()=>{const s=[...document.querySelectorAll("input,textarea,select")].map(e=>parseFloat(getComputedStyle(e).fontSize));return s.length+" "+Math.min(...s)})()')
gate "font-size of inputs and selects, /stake, 360 (count min)" "$r" ">= 16" "$(ge "${r#* }" 16)"

FIT='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const d=document.documentElement;const sw=d.scrollWidth-d.clientWidth;let right=0;for(const e of document.querySelectorAll("body *")){const r=e.getBoundingClientRect();if(r.width>0&&r.height>0&&r.right>right)right=r.right}d.style.fontSize="32px";await w(400);let c=0;for(const e of document.querySelectorAll("body *")){const s=getComputedStyle(e);if((s.overflowX==="hidden"||s.overflowY==="hidden")&&e.scrollHeight>e.clientHeight+1)c++}return sw+" "+Math.round(right)+" "+innerWidth+" "+c})()'
for size in 320x780 390x844; do
  for p in / /positions "/p/$wid" /stake /how; do
    r=$(ev "$p?$WORST" "$size" "$FIT" 2500)
    set -- $r
    gate "worst $p at ${size%x*}: scrollWidth - clientWidth" "${1:-none}" "<= 0" "$(le "${1:-1}" 0)"
    gate "worst $p at ${size%x*}: largest rect right" "${2:-none}" "<= ${3:-0}" "$(le "${2:-1}" "${3:-0}")"
    gate "worst $p at ${size%x*}, root 32px: clipped overflow hidden boxes" "${4:-none}" "0" "$([ "${4:-1}" = 0 ] && echo 1 || echo 0)"
  done
done

TAP='(()=>{const bad=[...document.querySelectorAll("button,a[href]")].filter(e=>e.getClientRects().length>0).filter(e=>{const r=e.getBoundingClientRect();return r.width<44||r.height<44}).map(e=>(e.getAttribute("aria-label")||e.textContent).trim().slice(0,24));return bad.length+" "+bad.join("|")})()'
first=$(echo $ids | cut -d' ' -f1)
for p in / /positions "/p/$first" /stake /how; do
  r=$(ev "$p?$D=live" 390x844 "$TAP")
  gate "targets under 44x44 at 390 on $p" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
done

# ---- pre-flight greps over the shipped sources ----
EM=$(printf '\342\200\224')
EN=$(printf '\342\200\223')
hits() { grep -rnE -e "$1" app/src app/index.html app/public | wc -l | tr -d ' '; }
for pat in "$EM|$EN" 'maximum-scale|user-scalable' '100vh' 'userAgent|ontouchstart|maxTouchPoints' "$D=$W" 'outline: *(none|0)' 'word-break: *break-all' 'transition: all'; do
  r=$(hits "$pat")
  label=$pat
  [ "$pat" = "$EM|$EN" ] && label="em and en dashes"
  gate "grep $label" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
done
# Identifiers only are let through (the Bet route's import, its element, its CSS class); copy in routes/bet.tsx is checked.
r=$(grep -rnE '\bbet\b|\btrade\b|\bodds\b' --include=*.tsx app/src | grep -vE 'from "\./routes/bet\.tsx"|<Bet />|className="bet"' | wc -l | tr -d ' ')
gate "copy grep bet, trade, odds" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
r=$(grep -rnE 'guaranteed|\bsafe\b' --include=*.tsx app/src | grep -v 'safe-area' | wc -l | tr -d ' ')
gate "copy grep guaranteed, safe" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"

echo "---"
echo "gates failed: $fails"
[ "$fails" -eq 0 ]
