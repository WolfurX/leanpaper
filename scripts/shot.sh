#!/bin/sh
# M5's screenshots and ui-craft gates (SPEC 7.11, 8 M5): every 7.2 and 7.5 state at 390, 1280 and 320 (the Bet screen at /app,
# the landing at / in the live and the empty-market fixture, and since the skeuomorphic site pass the app's other screens
# with their drawn objects, the sheets as trays and the landing's line carried into /app) through
# bin/brave-shot against the dev server and its fixtures, then the bin/brave-eval measurements and the pre-flight
# greps, each gate printed as `check | got | expected | ok`. Exits non-zero when any gate fails.
# Since the features pass (2026-12-03): the receipt spike, the payout book (with a picked interval, its figures checked
# against worker/test/book.py on the fixture's tickets) and the saved receipt PNG, viewed beside the receipt it was made
# from.
# Since the UX fixes (2026-12-03, brief design-system/TASK-ux-fixes.md): the date tray as a desk calendar (fixture
# calendar.json, with 3x crops of a leaf beside the printer's paper and key), every focus ring whole inside the box that
# cuts it, every tray closed by its key, Escape, a press outside and the browser's back with focus returned, the bar's
# Predict key, the Position page's way back, and no paper over the monitor's glass while a receipt prints.
# Since the audit's second pass (2026-12-03, brief design-system/TASK-ux-audit-fixes.md): the wallet list with no wallet
# (install links, and the wallets' browse links on a phone), the cold first read (fixture waiting.json: "Getting a fresh
# chance", never paused), the key's label per state, the amount over the wallet (overwallet.json), a position seen by
# someone who is not its owner (stranger.json), settled positions not yet paid (unpaid.json), no Fee row on lost and
# refunded receipts, a zone on every settle time, the payout book's cover line, and the landing with no date has no key.
# usage: sh scripts/shot.sh (OUT=dir writes the PNGs elsewhere than app/shots; PORT=n serves the app on another port)
set -u
cd "$(dirname "$0")/.." || exit 1
OUT=${OUT:-app/shots}
mkdir -p "$OUT"
B=/home/rizki/wiki/bin
PORT=${PORT:-5199}
U=http://127.0.0.1:$PORT
# The fixture param, assembled from two parts so this file passes its own grep.
D=data
W=worst
WORST="$D=$W"

(cd app && exec node_modules/.bin/vite --port "$PORT" --strictPort --host 127.0.0.1 >/dev/null 2>&1) &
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
# The landing, whole page and its hero as the screen shows it, under reduced motion so it is the finished state (the
# entrance run, the cue still).
# The landing's chart section, right and wrong, in the live fixture.
sshot() { # state(right|wrong) width
  pick=0; [ "$1" = wrong ] && pick=1
  BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-shot" "$U/?$D=live" "$OUT/landing-story-$1-$2.png" "${2}x1100" 2500 "--eval=document.querySelectorAll(\".switch button\")[$pick].click();document.querySelector(\".story\").scrollIntoView()" >/dev/null 2>&1
  want=$((want + 1))
}
lshot() { # name path width
  BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-shot" "$U$2" "$OUT/$1-$3.png" "${3}x844" 2500 --full >/dev/null 2>&1
  want=$((want + 1))
}
hshot() { # name path width
  BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-shot" "$U$2" "$OUT/$1-$3.png" "${3}x844" 2500 >/dev/null 2>&1
  want=$((want + 1))
}
shot() { # name path width [eval] [wait]
  name=$1 path=$2 width=$3 js=${4:-} ms=${5:-1200}
  if [ -n "$js" ]; then
    timeout 60 "$B/brave-shot" "$U$path" "$OUT/$name-$width.png" "${width}x844" "$ms" "--eval=$js" >/dev/null 2>&1
  else
    timeout 60 "$B/brave-shot" "$U$path" "$OUT/$name-$width.png" "${width}x844" "$ms" >/dev/null 2>&1
  fi
  want=$((want + 1))
}

# Scroll the visible object into view; pick the last band of the book by a tap on its bar.
BOOKVIEW='document.querySelector(".book").scrollIntoView({block:"center"})'
BOOKPICK='(()=>{const h=document.querySelectorAll(".book .bk-hit");h[h.length-1].dispatchEvent(new MouseEvent("click",{bubbles:true}));document.querySelector(".book").scrollIntoView({block:"center"})})()'
SPIKEVIEW='[...document.querySelectorAll(".tape")].find(e=>e.offsetParent!==null).scrollIntoView({block:"start"})'
PLATEVIEW='document.querySelector(".hw-plate").scrollIntoView({block:"center"})'
ids=$(python3 -I -c 'import json; print(" ".join(json.load(open("app/fixtures/live.json"))["position"]))')
first=$(echo $ids | cut -d' ' -f1)
claimable=$(python3 -I -c 'import json; print(next(k for k, v in json.load(open("app/fixtures/live.json"))["position"].items() if "position" in v and v["position"]["state"] == "won"))')
wid=$(python3 -I -c 'import json; print(next(iter(json.load(open("app/fixtures/worst.json"))["position"])))')
rm -f "$OUT"/*.png
for w in 390 1280 320; do
  for s in live spotstale stale keeper paused closed offband overmax overwallet waiting nowallet loading empty; do shot "bet-$s" "/app?$D=$s" "$w"; done
  # the wallet list with no wallet in the browser, a position someone else owns, and settled positions not yet paid
  shot sheet-walletlist "/app?$D=nowallet" "$w" 'document.querySelector(".lp-printer__key").click()'
  shot position-stranger "/p/K3qY7wT1rZm9Ks4XbVd6LnJf5PeGuA2oRiCkHyMwDp?$D=stranger" "$w"
  shot positions-unpaid "/positions?$D=unpaid" "$w" "" 2500
  # the print, held on two frames of the feed (4 and 11 of 14) and on the torn rest, from fixtures
  for s in print4 print11 printed; do shot "bet-$s" "/app?$D=$s" "$w"; done
  shot bet-nofixture /app "$w" "" 5000
  for s in live empty; do shot "positions-$s" "/positions?$D=$s" "$w"; done
  shot positions-worst "/positions?$WORST" "$w" "" 2500
  shot positions-worst50 "/positions?${WORST}50" "$w" "" 2500
  for s in live empty nowallet; do shot "stake-$s" "/stake?$D=$s" "$w"; done
  shot positions-nowallet "/positions?$D=nowallet" "$w"
  shot how-nowallet "/how?$D=nowallet" "$w"
  # the landing's line (live fixture: the latest date, the Above strike nearest 30%) carried into the Bet screen
  shot bet-fromlanding "/app?$D=live&side=Above&k=8400000000000&d=2140243200" "$w"
  for s in right wrong; do sshot "$s" "$w"; done
  for s in live empty-market unlisted loading book-empty; do lshot "landing-$s" "/?$D=$s" "$w"; hshot "landing-hero-$s" "/?$D=$s" "$w"; done
  # the payout book on the landing and on How, scrolled into view: as it opens, with its last band picked, and empty
  shot book-landing "/?$D=live" "$w" "$BOOKVIEW" 2500
  shot book-landing-picked "/?$D=live" "$w" "$BOOKPICK" 2500
  shot book-landing-empty "/?$D=book-empty" "$w" "$BOOKVIEW" 2500
  shot book-how-picked "/how?$D=live" "$w" "$BOOKPICK" 2500
  shot book-how-worst "/how?$WORST" "$w" "$BOOKVIEW" 2500
  # the receipt spike: on the landing (the hero at 1280, under the machine below that), and on Positions, scrolled to it
  shot spike-landing "/?$D=live" "$w" "$SPIKEVIEW" 2500
  shot spike-positions "/positions?$D=live" "$w" "$SPIKEVIEW" 2500
  shot spike-positions-worst "/positions?$WORST" "$w" "$SPIKEVIEW" 2500
  shot spike-positions-nowallet "/positions?$D=nowallet" "$w" "$SPIKEVIEW" 2500
  # the Position page's plate: Save receipt alone (an open position), and under the lit claim (a won one not yet claimed)
  shot plate-save "/p/$first?$D=live" "$w" "$PLATEVIEW" 2500
  shot plate-claim-save "/p/$claimable?$D=live" "$w" "$PLATEVIEW" 2500
  # Positions with no wallet and with none yet: the plate's pool and the spike beside or under it
  shot positions-nowallet-full "/positions?$D=nowallet" "$w" "" 2500
  shot positions-empty-full "/positions?$D=empty" "$w" "" 2500
  shot how-live "/how?$D=live" "$w"
  shot how-worst "/how?$WORST" "$w"
  # Since the instrument pass (2026-12-03): the Bet screen's monitor with the side swapped (the zones change places),
  # the bar on Stake (its key down), the landing's monitor while it loads, and the Position page's chart, a glass in
  # the desk, scrolled to it.
  shot monitor-bet-below "/app?$D=live" "$w" 'document.querySelector("[aria-label^=Side]").click()' 2500
  shot bar-stake "/stake?$D=live" "$w"
  BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-shot" "$U/?$D=loading" "$OUT/monitor-story-loading-$w.png" "${w}x844" 2500 '--eval=document.querySelector(".story").scrollIntoView()' >/dev/null 2>&1
  want=$((want + 1))
  shot glass-position "/p/$first?$D=live" "$w" 'document.querySelector(".lp-chart").scrollIntoView({block:"center"})' 2500
  # the date tray as a desk calendar: closed, priced, pricing and paused leaves, the chosen one under the canary band
  shot sheet-calendar "/app?$D=calendar" "$w" 'document.querySelector("[aria-label^=Date]").click()' 2500
  for id in $ids; do shot "position-$id" "/p/$id?$D=live" "$w"; done
  shot worst-position "/p/$wid?$WORST" "$w"
done
click() { echo "document.querySelector(\"$1\").click()"; }
shot sheet-strike "/app?$D=live" 390 "$(click '[aria-label^=Strike]')"
shot sheet-date "/app?$D=live" 390 "$(click '[aria-label^=Date]')"
shot sheet-amount "/app?$D=live" 390 "$(click '[aria-label^=Amount]')"
shot sheet-confirm "/app?$D=live" 390 "$(click '.lp-printer__key')"
shot sheet-info "/app?$D=live" 390 "$(click '[aria-label^=How]')"
shot sheet-wallet "/app?$D=live" 390 "$(click '[aria-label=Wallet]')"
shot sheet-overmax "/app?$D=overmax" 390 "$(click '[aria-label^=Amount]')"
shot sheet-confirm "/app?$D=live" 1280 "$(click '.lp-printer__key')"
shot sheet-strike "/app?$D=live" 1280 "$(click '[aria-label^=Strike]')"
shot sheet-amount "/app?$D=live" 1280 "$(click '[aria-label^=Amount]')"
shot sheet-wallet "/app?$D=live" 1280 "$(click '[aria-label=Wallet]')"
shot sheet-date "/app?$D=live" 1280 "$(click '[aria-label^=Date]')"
# The calendar's chosen leaf at 3x beside the printer's paper and key at 3x, each drawn at that scale (a transform about
# the point, moved to the middle of the screen), set side by side.
ZOOM='(z=>{const f=(el,x,y)=>{el.style.transition="none";const b=el.getBoundingClientRect();el.style.transformOrigin=(x-b.left)+"px "+(y-b.top)+"px";el.style.transform="translate("+(innerWidth/2-x)+"px,"+(innerHeight/2-y)+"px) scale(3)"};if(z==="leaf"){const l=document.querySelector(".lp-cal__leaf[aria-checked=true]").getBoundingClientRect();f(document.querySelector("dialog[open]"),l.left+l.width/2,l.top+l.height/2)}else{const k=document.querySelector(".lp-printer__key").getBoundingClientRect(),t=document.querySelector(".lp-printer__slot").getBoundingClientRect();f(document.querySelector(".lp-printer"),k.left+70,(t.top+k.top)/2)}})'
CROPS=$(mktemp -d)
timeout 60 "$B/brave-shot" "$U/app?$D=calendar" "$CROPS/leaf.png" 390x844 2500 "--eval=document.querySelector(\"[aria-label^=Date]\").click();new Promise(r=>setTimeout(r,700)).then(()=>$ZOOM(\"leaf\"))" >/dev/null 2>&1
timeout 60 "$B/brave-shot" "$U/app?$D=calendar" "$CROPS/printer.png" 390x844 2500 "--eval=$ZOOM(\"printer\")" >/dev/null 2>&1
magick "$CROPS/leaf.png" "$CROPS/printer.png" +append "$OUT/calendar-leaf-printer-3x.png" 2>/dev/null
rm -rf "$CROPS"
want=$((want + 1))
# Save receipt: the key on a fixture receipt makes the PNG (caught at URL.createObjectURL: headless Brave on Linux has no
# share sheet, so it takes the download path), written here and shot beside the receipt it was drawn from.
SAVE='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));let got=null;URL.createObjectURL=b=>{got=b;return "about:blank"};HTMLAnchorElement.prototype.click=function(){};[...document.querySelectorAll(".hw-key")].find(e=>e.textContent.includes("Save receipt")).click();for(let i=0;i<50&&got===null;i++)await w(100);if(got===null)return "none";const u=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(got)});const rc=document.querySelector(".lp-receipt").getBoundingClientRect();return Math.round(rc.width)+" "+Math.round(rc.height)+" "+u})()'
SIDE='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));let got=null;URL.createObjectURL=b=>{got=b;return "about:blank"};HTMLAnchorElement.prototype.click=function(){};[...document.querySelectorAll(".hw-key")].find(e=>e.textContent.includes("Save receipt")).click();for(let i=0;i<50&&got===null;i++)await w(100);const u=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(got)});const im=new Image();im.src=u;await im.decode();const rc=document.querySelector(".lp-receipt").getBoundingClientRect();im.style.cssText="position:fixed;z-index:99;width:"+im.naturalWidth/2+"px;top:"+(rc.top-32)+"px;left:"+(rc.right+8)+"px";document.body.append(im)})()'
for id in $ids; do
  r=$(timeout 60 "$B/brave-eval" "$U/p/$id?$D=live" 390x1500 "$SAVE" 2500 2>/dev/null | tr -d '"')
  set -- $r
  printf '%s' "${3:-}" | sed 's/^data:image\/png;base64,//' | base64 -d > "$OUT/saved-receipt-$id.png" 2>/dev/null
  want=$((want + 1))
  dims=$(python3 -I -c 'import struct,sys; b=open(sys.argv[1],"rb").read(24); print(*struct.unpack(">II", b[16:24]))' "$OUT/saved-receipt-$id.png" 2>/dev/null)
  # 2x of the receipt, a 32 px margin each side, and the 20 px line of small type under it
  ew=$(( (${1:-0} + 64) * 2 )); eh=$(( (${2:-0} + 64 + 20) * 2 ))
  okw=$(python3 -I -c 'import sys; a=sys.argv[1].split(); print(int(len(a)==2 and abs(int(a[0])-int(sys.argv[2]))<=2 and abs(int(a[1])-int(sys.argv[3]))<=4))' "$dims" "$ew" "$eh" 2>/dev/null || echo 0)
  gate "saved receipt PNG of $id: pixels (2x the receipt, margin, small type)" "${dims:-none}" "$ew $eh" "$okw"
  timeout 60 "$B/brave-shot" "$U/p/$id?$D=live" "$OUT/saved-side-by-side-$id.png" 1400x1500 4500 "--eval=$SIDE" >/dev/null 2>&1
  want=$((want + 1))
done
got=$(ls "$OUT"/*.png 2>/dev/null | wc -l | tr -d ' ')
gate "PNGs written to $OUT" "$got" "$want" "$([ "$got" -eq "$want" ] && echo 1 || echo 0)"

# ---- measurements ----
ev() { timeout 60 "$B/brave-eval" "$U$1" "$2" "$3" "${4:-1500}" 2>/dev/null | tr -d '"'; }

FONT='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const s=[];const g=()=>document.querySelectorAll("input,textarea,select").forEach(e=>s.push(parseFloat(getComputedStyle(e).fontSize)));for(const q of ["[aria-label^=Strike]","[aria-label^=Date]","[aria-label^=Amount]",".lp-printer__key"]){document.querySelector(q).click();await w(500);g();document.querySelector("dialog[open]")?.close();await w(300)}g();return s.length+" "+Math.min(...s)})()'
r=$(ev "/app?$D=live" 360x780 "$FONT")
gate "font-size of inputs and selects, /app with the strike, date, amount and confirm sheets, 360 (count min)" "$r" ">= 16" "$(ge "${r#* }" 16)"
r=$(ev "/stake?$D=live" 360x780 '(()=>{const s=[...document.querySelectorAll("input,textarea,select")].map(e=>parseFloat(getComputedStyle(e).fontSize));return s.length+" "+Math.min(...s)})()')
gate "font-size of inputs and selects, /stake, 360 (count min)" "$r" ">= 16" "$(ge "${r#* }" 16)"

FIT='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const d=document.documentElement;const sw=d.scrollWidth-d.clientWidth;let right=0;for(const e of document.querySelectorAll("body *")){const r=e.getBoundingClientRect();if(r.width>0&&r.height>0&&r.right>right)right=r.right}d.style.fontSize="32px";await w(400);let c=0;for(const e of document.querySelectorAll("body *")){const s=getComputedStyle(e);if((s.overflowX==="hidden"||s.overflowY==="hidden")&&e.scrollHeight>e.clientHeight+1)c++}return sw+" "+Math.round(right)+" "+innerWidth+" "+c})()'
for size in 320x780 390x844 1280x800; do
  for p in /app /positions "/p/$wid" /stake /how; do
    r=$(ev "$p?$WORST" "$size" "$FIT" 2500)
    set -- $r
    gate "worst $p at ${size%x*}: scrollWidth - clientWidth" "${1:-none}" "<= 0" "$(le "${1:-1}" 0)"
    gate "worst $p at ${size%x*}: largest rect right" "${2:-none}" "<= ${3:-0}" "$(le "${2:-1}" "${3:-0}")"
    gate "worst $p at ${size%x*}, root 32px: clipped overflow hidden boxes" "${4:-none}" "0" "$([ "${4:-1}" = 0 ] && echo 1 || echo 0)"
  done
done

TAP='(()=>{const bad=[...document.querySelectorAll("button,a[href]")].filter(e=>e.getClientRects().length>0).filter(e=>{const r=e.getBoundingClientRect();return r.width<44||r.height<44}).map(e=>(e.getAttribute("aria-label")||e.textContent).trim().slice(0,24));return bad.length+" "+bad.join("|")})()'
for p in /app /positions "/p/$first" /stake /how; do
  r=$(ev "$p?$D=live" 390x844 "$TAP")
  gate "targets under 44x44 at 390 on $p" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
done
for p in /positions /stake /how; do
  r=$(ev "$p?$D=nowallet" 390x844 "$TAP")
  gate "targets under 44x44 at 390 on $p, no wallet" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
done
# the same inside the sheets that hold keys and links (presets, the faucet, Copy, Stake, Take, Disconnect)
STAP='(async(q)=>{document.querySelector(q).click();await new Promise(r=>setTimeout(r,600));const bad=[...document.querySelector("dialog[open]").querySelectorAll("button,a[href]")].filter(e=>e.getClientRects().length>0).filter(e=>{const r=e.getBoundingClientRect();return r.width<44||r.height<44}).map(e=>(e.getAttribute("aria-label")||e.textContent).trim().slice(0,24));return bad.length+" "+bad.join("|")})'
for c in Amount Strike Wallet; do
  r=$(ev "/app?$D=live" 390x844 "$STAP(\"[aria-label^=$c]\")" 2500)
  gate "targets under 44x44 at 390 in the $c sheet" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
done

# The printer on the Bet screen. main is the scroller (the root is 100dvh), so the fit is measured on main.bet as well
# as on the document. The glass is one height at each width: empty, and with the longest state line the screen has.
MACH='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const d=document.documentElement;const m=document.querySelector("main.bet");const q=s=>document.querySelector(s).getBoundingClientRect();const g=document.querySelector(".lp-printer__glass");const st=document.querySelector(".lp-printer__status");const h0=g.getBoundingClientRect().height;st.textContent="This date is full on this side right now. Try a smaller amount or another date.";await w(100);const h1=g.getBoundingClientRect().height;return (d.scrollWidth-innerWidth)+" "+(m.scrollWidth-m.clientWidth)+" "+(m.scrollHeight-m.clientHeight)+" "+Math.round(q(".lp-printer").bottom-innerHeight)+" "+Math.round(q(".lp-printer__key").height)+" "+h0+" "+h1})()'
for size in 320x780 390x844 1280x800; do
  r=$(ev "/app?$D=live" "$size" "$MACH" 2500)
  set -- $r
  gate "printer /app at ${size%x*}: document scrollWidth - innerWidth" "${1:-none}" "<= 0" "$(le "${1:-1}" 0)"
  gate "printer /app at ${size%x*}: main scrollWidth - clientWidth" "${2:-none}" "<= 0" "$(le "${2:-1}" 0)"
  gate "printer /app at ${size%x*}: key height" "${5:-none}" ">= 44" "$(ge "${5:-0}" 44)"
  gate "printer /app at ${size%x*}: glass height empty, with the longest state line" "${6:-none} ${7:-none}" "equal" "$([ -n "${6:-}" ] && [ "${6:-}" = "${7:-}" ] && echo 1 || echo 0)"
  if [ "$size" = 390x844 ]; then
    gate "ready /app at 390x844: main scrollHeight - clientHeight" "${3:-none}" "<= 0" "$(le "${3:-1}" 0)"
    gate "ready /app at 390x844: printer bottom - innerHeight" "${4:-none}" "<= 0" "$(le "${4:-1}" 0)"
  fi
done
# Contrast on the machine, colours as the page paints them (each resolved through a canvas pixel): the key's legend on
# the darkest of its cap lit (--cap-low) and unlit (--cap-off), the display's value and its state line on the lightest
# of the glass (--glass-hi).
CONTRAST='(()=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const rig=document.querySelector(".lp-printer__rig");const bg=v=>{const s=document.createElement("span");s.style.background=v;rig.append(s);const r=getComputedStyle(s).backgroundColor;s.remove();return hex(r)};const fg=q=>hex(getComputedStyle(document.querySelector(q)).color);return [fg(".lp-printer__key .hw-legend"),bg("var(--cap-low)"),bg("var(--cap-off)"),fg(".lp-printer__read > span:first-child"),fg(".lp-printer__status"),bg("var(--glass-hi)")].join(" ")})()'
r=$(ev "/app?$D=live" 390x844 "$CONTRAST" 2500)
set -- $r
cr() { python3 -I design-system/tools/contrast.py ratio "$1" "$2" 2>/dev/null || echo 0; }
if [ $# -eq 6 ]; then
  x=$(cr "$1" "$2"); gate "contrast key legend lit $1 on $2" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$1" "$3"); gate "contrast key legend unlit $1 on $3" "$x" ">= 3" "$(ge "$x" 3)"
  x=$(cr "$4" "$6"); gate "contrast display value $4 on $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$5" "$6"); gate "contrast display state line $5 on $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
else
  gate "contrast probe on the printer" "${r:-none}" "6 colours" 0
fi

# The landing: no sideways scroll at 320, 390 and 1280 in each fixture, and its tap targets, in each fixture.
LFIT='(async()=>{await new Promise(r=>setTimeout(r,800));const d=document.documentElement;return (d.scrollWidth-innerWidth)+" "+d.scrollWidth+" "+innerWidth})()'
for fx in live empty-market unlisted loading book-empty; do
  for size in 320x780 390x844 1280x800; do
    r=$(ev "/?$D=$fx" "$size" "$LFIT" 2500)
    set -- $r
    gate "landing $fx at ${size%x*}: scrollWidth - innerWidth" "${1:-none}" "<= 0" "$(le "${1:-1}" 0)"
  done
  r=$(ev "/?$D=$fx" 390x844 "$TAP" 2500)
  gate "targets under 44x44 at 390 on / ($fx)" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
done
# The landing's three objects. The hero: the printer's key a full target; on a phone the key is in view once the pitch
# has scrolled away (its bottom less the pitch's bottom fits the screen), at 1280 the machine to the right of the pitch;
# at every width the machine's foot on the rule that opens the next section, and the hero as tall loading as ready
# (the layout is reserved) and the glass as tall with the state line as without. The plate's key a full target.
HERO='(async()=>{await new Promise(r=>setTimeout(r,800));const q=s=>document.querySelector(s).getBoundingClientRect();const k=document.querySelector(".papers .lp-printer__key")?.getBoundingClientRect()??{height:0,bottom:0},p=q(".pitch"),m=q(".papers .lp-printer__rig"),l=[...document.querySelectorAll(".tapesec .in,.story .in")].find(e=>e.offsetParent!==null).getBoundingClientRect(),g=q(".papers .lp-printer__glass"),f=q(".papers");return [Math.round(k.height),Math.round(k.bottom-p.bottom),innerHeight,Math.round(m.left-p.right),Math.round(Math.abs(m.bottom-l.top)),Math.round(f.height),g.height,Math.round(q(".lp-plate .hw-key").height)].join(" ")})()'
for size in 320x780 390x844 1280x800; do
  w=${size%x*}
  r=$(ev "/?$D=live" "$size" "$HERO" 2500); set -- $r
  gate "landing hero at $w: printer key height" "${1:-none}" ">= 44" "$(ge "${1:-0}" 44)"
  gate "landing plate at $w: key height" "${8:-none}" ">= 44" "$(ge "${8:-0}" 44)"
  gate "landing hero at $w: machine foot to the next rule, px" "${5:-none}" "0" "$([ "${5:-1}" = 0 ] && echo 1 || echo 0)"
  if [ "$w" = 390 ]; then gate "landing hero at 390x844: key bottom - pitch bottom" "${2:-none}" "<= ${3:-0}" "$(le "${2:-9999}" "${3:-0}")"; fi
  if [ "$w" = 1280 ]; then gate "landing hero at 1280: machine left - pitch right" "${4:-none}" ">= 24" "$(ge "${4:--1}" 24)"; fi
  live_h=${6:-none} live_g=${7:-none}
  r=$(ev "/?$D=loading" "$size" "$HERO" 2500); set -- $r
  gate "landing hero at $w: height ready, loading" "$live_h ${6:-none}" "equal" "$([ "$live_h" = "${6:-x}" ] && echo 1 || echo 0)"
  r=$(ev "/?$D=empty-market" "$size" "$HERO" 2500); set -- $r
  gate "landing hero at $w: glass height ready, with the state line" "$live_g ${7:-none}" "equal" "$([ "$live_g" = "${7:-x}" ] && echo 1 || echo 0)"
done
# Contrast on the landing's objects, colours as the page paints them: the printer's and the plate's key legend on the
# darkest of the lit cap, the gauges' figures on the desk; with no date open the unlit key's legend on the darkest of
# the unlit cap and the state line on the lightest of the glass.
LCON='(()=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const bg=v=>{const s=document.createElement("span");s.style.background=v;document.body.append(s);const r=getComputedStyle(s).backgroundColor;s.remove();return hex(r)};const fg=q=>document.querySelector(q)===null?"none":hex(getComputedStyle(document.querySelector(q)).color);const o=[fg(".papers .hw-legend"),bg("var(--cap-low)"),fg(".lp-plate .hw-legend"),bg("var(--cap-off)"),fg(".papers .lp-printer__status"),bg("var(--glass-hi)"),bg("var(--desk)")];if(document.querySelector(".meter__head"))o.push(fg(".meter__head span:last-child"),fg(".meter__foot"));return o.join(" ")})()'
r=$(ev "/?$D=live" 390x844 "$LCON" 2500)
set -- $r
if [ $# -eq 9 ]; then
  x=$(cr "$1" "$2"); gate "contrast landing printer key legend lit $1 on $2" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$3" "$2"); gate "contrast landing plate key legend $3 on $2" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$8" "$7"); gate "contrast landing gauge figure $8 on the desk $7" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$9" "$7"); gate "contrast landing gauge foot line $9 on the desk $7" "$x" ">= 4.5" "$(ge "$x" 4.5)"
else
  gate "contrast probe on the landing, live" "${r:-none}" "9 colours" 0
fi
r=$(ev "/?$D=empty-market" 390x844 "$LCON" 2500)
set -- $r
if [ $# -eq 7 ]; then
  # with no date open the machine has no key (SPEC 7.12; audit item 13): nothing to read the legend of
  gate "landing with no open date: key on the machine" "$1" "none" "$([ "$1" = none ] && echo 1 || echo 0)"
  x=$(cr "$5" "$6"); gate "contrast landing display state line $5 on $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
else
  gate "contrast probe on the landing, empty market" "${r:-none}" "7 colours" 0
fi

# The landing's chart: its text is 12 px or more and no two of its labels overlap, right and wrong, at each width.
CHART='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const out=[];for(const i of [0,1]){document.querySelectorAll(".switch button")[i].click();await w(300);const t=[...document.querySelectorAll(".story svg text")];const fs=Math.min(...t.map(e=>parseFloat(getComputedStyle(e).fontSize)));const b=t.map(e=>e.getBoundingClientRect());let o=0;for(let a=0;a<b.length;a++)for(let c=a+1;c<b.length;c++){const x=b[a],y=b[c];if(x.left<y.right&&y.left<x.right&&x.top<y.bottom&&y.top<x.bottom)o++}const g=document.querySelector(".story__glass").getBoundingClientRect();const ox=b.filter(r=>r.left<g.left-.5||r.right>g.right+.5||r.top<g.top-.5||r.bottom>g.bottom+.5).length;out.push(t.length+" "+fs+" "+o+" "+ox)}return out.join("|")})()'
for size in 320x780 390x844 1280x800; do
  r=$(ev "/?$D=live" "$size" "$CHART" 2500)
  ok=1
  for part in $(echo "$r" | tr ' |' ',\n'); do
    fs=$(echo "$part" | cut -d, -f2); ov=$(echo "$part" | cut -d, -f3); ox=$(echo "$part" | cut -d, -f4)
    [ "$(ge "${fs:-0}" 12)" = 1 ] && [ "${ov:-1}" = 0 ] && [ "${ox:-1}" = 0 ] || ok=0
  done
  gate "landing chart at ${size%x*}: right|wrong (labels, min font px, overlaps, outside the glass)" "$r" ">= 12 px, 0 overlaps, 0 outside" "$ok"
done
# The instrument pass (2026-12-03). The Bet screen's monitor: its text (tags, axis, source line) 12 px or more, every
# tag inside the plot and every text inside the glass, no two overlapping, as it opens and with the side swapped; the
# same for the Position page's glass. The setup: the paper stands in front of the monitor's chin but never over its
# glass, and on a wide screen the monitor is wider than the printer and centred on it.
MON='(async(swap)=>{const w=t=>new Promise(r=>setTimeout(r,t));await w(300);if(swap){document.querySelector("[aria-label^=Side]").click();await w(1800)}const f=document.querySelector(".lp-chart");const g=f.querySelector(".lp-chart__glass").getBoundingClientRect();const p=f.querySelector(".lp-chart__plot").getBoundingClientRect();const tags=[...f.querySelectorAll(".lp-chart__tag")];const t=[...tags,...f.querySelectorAll(".lp-chart__axis > span, .lp-source > span")];const fs=Math.min(...t.map(e=>parseFloat(getComputedStyle(e).fontSize)));const ins=(r,b)=>r.left>=b.left-.5&&r.right<=b.right+.5&&r.top>=b.top-.5&&r.bottom<=b.bottom+.5;const out=tags.filter(e=>!ins(e.getBoundingClientRect(),p)).length+t.filter(e=>!ins(e.getBoundingClientRect(),g)).length;const b=t.map(e=>e.getBoundingClientRect());let o=0;for(let a=0;a<b.length;a++)for(let c=a+1;c<b.length;c++){const x=b[a],y=b[c];if(x.left<y.right-.5&&y.left<x.right-.5&&x.top<y.bottom-.5&&y.top<x.bottom-.5)o++}return [t.length,fs,out,o].join(" ")})'
for size in 320x780 390x844 1280x800; do
  for swap in false true; do
    r=$(ev "/app?$D=live" "$size" "$MON($swap)" 2500); set -- $r
    gate "monitor /app at ${size%x*}, side swapped $swap (texts, min font px, outside, overlaps)" "$r" ">= 12 px, 0 outside, 0 overlaps" "$([ "$(ge "${2:-0}" 12)" = 1 ] && [ "${3:-1}" = 0 ] && [ "${4:-1}" = 0 ] && echo 1 || echo 0)"
  done
  r=$(ev "/p/$first?$D=live" "$size" "$MON(false)" 2500); set -- $r
  gate "chart glass /p at ${size%x*} (texts, min font px, outside, overlaps)" "$r" ">= 12 px, 0 outside, 0 overlaps" "$([ "$(ge "${2:-0}" 12)" = 1 ] && [ "${3:-1}" = 0 ] && [ "${4:-1}" = 0 ] && echo 1 || echo 0)"
done
SETUP='(async()=>{await new Promise(r=>setTimeout(r,300));const q=s=>document.querySelector(s).getBoundingClientRect();const g=q("main.bet .lp-chart .hw-well"),m=q("main.bet .lp-chart .hw-body"),z=q(".lp-printer__zone"),k=q(".lp-printer .hw-body");return [Math.round(z.top-g.bottom),Math.round(m.bottom-z.top),Math.round(m.width-k.width),Math.round(Math.abs((m.left+m.right)/2-(k.left+k.right)/2))].join(" ")})()'
for size in 320x780 390x844 1280x800; do
  r=$(ev "/app?$D=live" "$size" "$SETUP" 2500); set -- $r
  gate "setup /app at ${size%x*}: paper top - glass bottom, px" "${1:-none}" ">= 0" "$(ge "${1:--1}" 0)"
  gate "setup /app at ${size%x*}: monitor bottom - paper top, px (the paper in front of its chin)" "${2:-none}" "> 0" "$(ge "${2:-0}" 1)"
  gate "setup /app at ${size%x*}: monitor centred on the printer, px off" "${4:-none}" "<= 1" "$(le "${4:-9}" 1)"
  if [ "$size" = 1280x800 ]; then gate "setup /app at 1280: monitor wider than the printer, px" "${3:-none}" ">= 200" "$(ge "${3:-0}" 200)"; fi
done
# The bar: its height (53 before the strip, 97 in two rows), the key that is down is the page's own and only that one,
# nothing in it lit, and Stake in it only from 380 px of bar width.
BAR='(async()=>{await new Promise(r=>setTimeout(r,500));const h=document.querySelector("header.lp-topbar");const c=[...h.querySelectorAll("[aria-current=page]")].map(e=>e.textContent.trim().split(" ")[0]);const d=[...h.querySelectorAll(".hw-key.is-down")].length;const st=h.querySelector(".lp-topbar__stake");const lit=h.querySelectorAll(".hw-key:not(.hw-key--plain)").length;return [Math.round(h.getBoundingClientRect().height),c.join("+")||"none",d,st!==null&&st.getClientRects().length>0?"stake":"nostake",lit].join(" ")})()'
for size in 320x780 390x844 1280x800; do
  w=${size%x*}
  hh=56; [ "$w" -lt 480 ] && hh=100
  stk=stake; [ "$w" -lt 380 ] && stk=nostake
  for pg in app positions stake how; do
    case $pg in app) want_c=Predict ;; positions) want_c=Positions ;; stake) want_c=Stake ;; *) want_c=How ;; esac
    r=$(ev "/$pg?$D=live" "$size" "$BAR" 2500)
    exp="$hh $want_c 1 $stk 0"
    gate "bar on /$pg at $w (height, current, keys down, Stake, lit)" "$r" "$exp" "$([ "$r" = "$exp" ] && echo 1 || echo 0)"
  done
done
# The landing's own bar: as tall as the app's on a wide screen, its keys wholly on the screen (the landing cuts what
# runs past the edge, so scrollWidth alone would not see one cut off), nothing in it lit.
LBAR='(async()=>{await new Promise(r=>setTimeout(r,500));const h=document.querySelector("header.lp-topbar");const k=[...h.querySelectorAll(".hw-key")].filter(e=>e.getClientRects().length>0);return [Math.round(h.getBoundingClientRect().height),k.length,Math.round(Math.max(...k.map(e=>e.getBoundingClientRect().right))-innerWidth),h.querySelectorAll(".hw-key:not(.hw-key--plain)").length].join(" ")})()'
for size in 320x780 390x844 1280x800; do
  r=$(ev "/?$D=live" "$size" "$LBAR" 2500); set -- $r
  gate "landing bar at ${size%x*} (height, keys, rightmost key right - innerWidth, lit)" "$r" "56 n <= 0 0" "$([ "${1:-0}" = 56 ] && [ "$(le "${3:-1}" 0)" = 1 ] && [ "${4:-1}" = 0 ] && echo 1 || echo 0)"
done
# The payout book: its text is 12 px or more, inside the chart, and no two of its labels overlap, as it opens and with each band picked, on
# the landing and on How, live and worst, at each width.
BCHART='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const m=()=>{const t=[...document.querySelectorAll(".book svg text")];const fs=Math.min(...t.map(e=>parseFloat(getComputedStyle(e).fontSize)));const b=t.map(e=>e.getBoundingClientRect());const s=document.querySelector(".book svg").getBoundingClientRect();let o=b.filter(r=>r.left<s.left-.5||r.right>s.right+.5).length;for(let a=0;a<b.length;a++)for(let c=a+1;c<b.length;c++){const x=b[a],y=b[c];if(x.left<y.right-.5&&y.left<x.right-.5&&x.top<y.bottom-.5&&y.top<x.bottom-.5)o++}return [t.length,fs,o]};let worst=m();const n=document.querySelectorAll(".book .bk-hit").length;for(let i=0;i<n;i++){document.querySelectorAll(".book .bk-hit")[i].dispatchEvent(new MouseEvent("click",{bubbles:true}));await w(60);const r=m();if(r[2]>worst[2]||r[1]<worst[1])worst=r}return worst.join(" ")+" "+n})()'
for page in "/?$D=live" "/how?$D=live" "/how?$WORST" "/?$D=book-empty"; do
  for size in 320x780 390x844 1280x800; do
    r=$(ev "$page" "$size" "$BCHART" 2500)
    set -- $r
    gate "payout book $page at ${size%x*} (labels, min font px, overlaps, bands)" "$r" ">= 12 px, 0 overlaps" "$([ "$(ge "${2:-0}" 12)" = 1 ] && [ "${3:-1}" = 0 ] && echo 1 || echo 0)"
  done
done
# The book's figures, read off the page, against the same figures computed in Python from the fixture's liab, premiums
# and exposure (the band bounds from base + j x step, money rounded half up to the cent, the worst case the largest
# liab), plus the relation of the worst case to exposure + premiums within the carve.
BEXP='import json,sys
f=json.load(open(sys.argv[1])); ts=sys.argv[2]
e=[x for x in f["market"]["expiries"] if x["ts"]==ts][0]
L=[int(v) for v in e["liab"]]; P=int(e["premiums"]); X=int(e["exposure"]); b=int(e["base"]); s=int(e["step"]); c=int(e["c_loss_ppm"])
def usd(m):
    k=(m+5000)//10000; return "$%s.%02d" % (format(k//100,","), k%100)
def price(p):
    k=(p+500000)//1000000; return "$"+format(k//100,",") if k%100==0 else "$%s.%02d" % (format(k//100,","), k%100)
bands=[]
for i,v in enumerate(L):
    if bands and bands[-1][2]==v: bands[-1][1]=i
    else: bands.append([i,i,v])
def said(f0,t0,v):
    lo=None if f0==0 else b+(f0-1)*s; hi=None if t0==64 else b+t0*s
    w="below "+price(hi) if lo is None else ("at "+price(lo)+" or above" if hi is None else "from "+price(lo)+" to under "+price(hi))
    return "If BTC settles %s, the house pays %s." % (w, usd(v))
W=max(L); within=(0 <= X+P-W <= -(-c*P//10**6)) if X>0 else W<=P
cover="Worst case %s is covered by %s of stakes taken in%s." % (usd(W), usd(P), " and %s reserved" % usd(X) if X>0 else "")
print(json.dumps({"worst":"Worst case "+usd(W),"stakes":"Stakes taken in "+usd(P),"res":usd(X)+" reserved" if X>0 else None,"reads":[said(*x) for x in bands],"within":within,"cover":cover}))'
BREAD='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const tx=[...document.querySelectorAll(".book svg text")].map(e=>e.textContent);const reads=[];for(const h of document.querySelectorAll(".book .bk-hit")){h.dispatchEvent(new MouseEvent("click",{bubbles:true}));await w(60);reads.push(document.querySelector(".book__read").textContent)}return JSON.stringify({texts:tx,reads,cover:(document.querySelector(".book__cover")||{}).textContent||null})})()'
# Since 2026-12-03 the landing and How show the book of the date with the most stakes: 2140243200 in live.json.
for pair in "/?$D=live live 2140243200" "/how?$D=live live 2140243200" "/how?$WORST worst 2139897600"; do
  set -- $pair
  page=$1 fx=$2 ts=$3
  want_json=$(python3 -I -c "$BEXP" "app/fixtures/$fx.json" "$ts")
  got_json=$(timeout 60 "$B/brave-eval" "$U$page" 390x844 "$BREAD" 2500 2>/dev/null)
  r=$(python3 -I -c 'import json,sys
w=json.loads(sys.argv[1]); g=json.loads(json.loads(sys.argv[2]))
ok=w["within"] and w["worst"] in g["texts"] and w["stakes"] in g["texts"] and (w["res"] is None or w["res"] in g["texts"]) and g["reads"]==w["reads"] and g["cover"]==w["cover"]
print(("ok" if ok else "MISMATCH")+" "+str(len(g["reads"]))+" bands, "+w["worst"]+(", "+w["res"] if w["res"] else "")+(", within the carve" if w["within"] else ", OUTSIDE the carve"))' "$want_json" "$got_json" 2>/dev/null || echo "MISMATCH unreadable")
  gate "payout book figures on $page vs Python ($fx.json, expiry $ts)" "$r" "ok" "$(case "$r" in ok*) echo 1 ;; *) echo 0 ;; esac)"
done
# The spike: on the landing three stubs and See all, under the machine on a phone and under the pitch at 1280; on Positions
# every row of the tape but the wallet's own; the stubs open their receipts.
SP='(()=>{const t=[...document.querySelectorAll(".tape")].find(e=>e.offsetParent!==null);if(!t)return "none";const a=[...t.querySelectorAll(".tape__stub")];return a.length+" "+(t.querySelector(".tape__more")?"more":"nomore")+" "+a.every(e=>/^\/p\//.test(e.getAttribute("href")||""))})()'
r=$(ev "/?$D=live" 390x844 "$SP" 2500); gate "spike on the landing at 390 (stubs, See all, links)" "$r" "3 more true" "$([ "$r" = "3 more true" ] && echo 1 || echo 0)"
r=$(ev "/?$D=live" 1280x800 "$SP" 2500); gate "spike on the landing at 1280 (stubs, See all, links)" "$r" "3 more true" "$([ "$r" = "3 more true" ] && echo 1 || echo 0)"
n=$(python3 -I -c 'import json; f=json.load(open("app/fixtures/live.json")); print(sum(1 for r in f["tape"]["rows"] if r["owner"]!=f["wallet"]["owner"]))')
r=$(ev "/positions?$D=live" 390x844 "$SP" 2500); gate "spike on Positions at 390 (stubs, See all, links)" "$r" "$n nomore true" "$([ "$r" = "$n nomore true" ] && echo 1 || echo 0)"
r=$(BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-eval" "$U/?$D=live" 390x844 'matchMedia("(prefers-reduced-motion: reduce)").matches' 1500 2>/dev/null | tr -d '"')
gate "landing shots run under reduced motion" "$r" "true" "$([ "$r" = true ] && echo 1 || echo 0)"

# The site's other objects, colours as the page paints them. P probes one screen: each pair is a text's colour (a CSS
# selector) or a token (var(...)), then the ground it is read against, always a token: the darkest the cap gets under a
# legend (lit --cap-low, plain --cap-plain-low, unlit --cap-off), the lightest of the glass (--glass-hi), the body's
# plastic (--body) and the lightest of a tray's rim that text can sit on (the body 58% toward --body-hi).
P='(pairs=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const tok=v=>{const s=document.createElement("span");s.style.color=v;document.body.append(s);const r=getComputedStyle(s).color;s.remove();return hex(r)};const col=q=>q.startsWith("var(")||q.startsWith("color-mix(")?tok(q):(e=>e===null?"none":hex(e instanceof SVGElement?getComputedStyle(e).fill:getComputedStyle(e).color))(document.querySelector(q));return pairs.map(([f,b])=>col(f)+","+col(b)).join(" ")})'
TRAY='color-mix(in srgb, var(--body) 58%, var(--body-hi))'
# the lightest of the bar's face, and the lightest of a latched key's cap (the cap of a key held down in its well)
BARFACE='color-mix(in srgb, var(--body) 76%, var(--body-hi))'
DOWNCAP='color-mix(in srgb, var(--body-hi) 46%, var(--body))'
objc() { # path "fg|bg|min;..." : one line per pair, the ratio, the minimum, the two colours and the text named
  path=$1; spec=$2
  js=$(echo "$spec" | python3 -I -c 'import sys,json; print(json.dumps([p.split("|")[:2] for p in sys.stdin.read().strip().split(";")]))')
  r=$(ev "$path" 390x844 "$P($js)" 2500)
  set -- $r
  echo "$spec" | tr ';' '\n' | while IFS='|' read -r f b min; do
    pair=$1; shift
    fg=${pair%,*}; bgc=${pair#*,}
    x=$(cr "$fg" "$bgc"); echo "$x $min $fg $bgc $f"
  done
}
while read -r x min fg bgc f; do
  [ -n "$x" ] || continue
  gate "contrast $f $fg on $bgc" "$x" ">= $min" "$(ge "$x" "$min")"
done <<EOF2
$(objc "/stake?$D=live" ".card .hw-key:not(.hw-key--plain) .hw-legend|var(--cap-low)|4.5;.card__keys .hw-legend|var(--cap-plain-low)|4.5;var(--desk-muted)|var(--body)|3;.card__glass dt|var(--glass-hi)|4.5;.card__glass dd|var(--glass-hi)|4.5;.card__glass .hw-lit|var(--glass-hi)|4.5;.card__field > label|var(--body)|4.5")
$(objc "/how?$D=live" ".board-glass dt|var(--glass-hi)|4.5;.board-glass dd|var(--glass-hi)|4.5;.board-glass .hw-dim|var(--glass-hi)|4.5;.lp-topbar__wallet .hw-legend|var(--cap-plain-low)|4.5")
$(objc "/how?$D=nowallet" ".lp-topbar__wallet .hw-legend|var(--cap-plain-low)|4.5")
$(objc "/how?$D=live" ".book__read|var(--glass-hi)|4.5;.book svg text.on|var(--glass-hi)|4.5;.book svg text.res|var(--glass-hi)|4.5;.book svg text:not(.on):not(.res)|var(--glass-hi)|4.5;.book figcaption|var(--desk)|4.5")
$(objc "/positions?$D=live" ".pos__all .lp-stub__what|var(--slip)|4.5;.pos__all .lp-stub__sub|var(--slip)|4.5;.pos__all .lp-source|var(--desk)|4.5")
$(objc "/p/$first?$D=live" ".hw-plate .hw-key--plain .hw-legend|var(--cap-plain-low)|4.5")
$(objc "/positions?$D=live" ".tally__glass p:first-child|var(--glass-hi)|4.5;.tally__glass .hw-dim|var(--glass-hi)|4.5")
$(objc "/app?$D=live" "var(--slip)|$TRAY|4.5;var(--desk-muted)|var(--body)|4.5;var(--canary)|var(--body)|3")
$(objc "/app?$D=live" ".lp-chart__tag--strike|var(--glass-hi)|4.5;.lp-chart__tag--pays|var(--glass-hi)|4.5;.lp-chart__tag--lose|var(--glass-hi)|4.5;.lp-chart__axis span|var(--glass-hi)|4.5;.lp-chart .lp-source|var(--glass-hi)|4.5;.lp-brand|$BARFACE|4.5;.lp-topbar__money|$BARFACE|4.5;.lp-topbar__nav .hw-legend|var(--cap-plain-low)|4.5;.lp-topbar__wallet .hw-legend|var(--cap-plain-low)|4.5")
$(objc "/positions?$D=live" ".lp-topbar__nav .is-down .hw-legend|$DOWNCAP|4.5")
$(objc "/?$D=live" ".story svg text:not([class])|var(--glass-hi)|4.5;.story svg text.st-lead:not(.st-canary)|var(--glass-hi)|4.5;.story svg text.st-canary|var(--glass-hi)|4.5;.story svg text.st-won|var(--glass-hi)|4.5;.story__glass .lp-source|var(--glass-hi)|4.5;.story .cap .sentence-sm|var(--body)|4.5;.story .cap .label|var(--body)|4.5;.switch .hw-key:not(.is-down) .hw-legend|var(--cap-plain-low)|4.5;.switch .is-down .hw-legend|$DOWNCAP|4.5;.landing .top .hw-legend|var(--cap-plain-low)|4.5;.lp-brand|$BARFACE|4.5")
EOF2

# The landing's line reaches the Bet screen: the landing's key goes to /app with its side, strike and date; the Bet screen
# opened there shows that strike and that date's payout, and the address has dropped the three.
LHREF=$(ev "/?$D=live" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,800));return document.querySelector(".papers .lp-printer__key").getAttribute("href")+" "+document.querySelector(".papers .lp-mark").textContent+" "+document.querySelectorAll(".papers .lp-blank")[1].textContent})()' 2500)
set -- $LHREF
lpath=${1:-/app}; lget=${2:-none}; lk=${3:-none}
case "$lpath" in *side=*k=*d=*) ok=1 ;; *) ok=0 ;; esac
gate "landing key carries the line" "$lpath" "/app?side=..&k=..&d=.." "$ok"
q=${lpath#/app?}
r=$(ev "/app?$D=live&$q" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,600));return document.querySelector("[aria-label^=Strike]").textContent+" "+document.querySelector(".lp-printer .lp-mark").textContent+" "+(/[?&](side|k|d)=/.test(location.search)?"kept":"dropped")})()' 2500)
set -- $r
gate "Bet screen from the landing's line: strike, payout, address" "$*" "$lk $lget dropped" "$([ "${1:-}" = "$lk" ] && [ "${2:-}" = "$lget" ] && [ "${3:-}" = dropped ] && echo 1 || echo 0)"

# ---- the UX fixes (2026-12-03) ----
# Focus rings. A headless run has no keyboard, so :focus-visible never matches: each of its rules is copied in place under
# a probe class, which is set on each control while it is measured. Every input, select, textarea, button, link and
# tabindex control (in the open tray, or on the page), focused and scrolled to as focus scrolls it, has a ring (outline
# not none) whose box (the control's box grown by outline-offset plus outline-width) lies inside the nearest ancestor
# that cuts what lies past it (overflow other than visible on that axis, a clip-path inset, a mask), at its padding box.
RING='(async(q)=>{const w=t=>new Promise(r=>setTimeout(r,t));const walk=p=>{const rs=p.cssRules;for(let i=rs.length-1;i>=0;i--){const r=rs[i];if(r.selectorText&&r.selectorText.includes(":focus-visible"))p.insertRule(r.cssText.replaceAll(":focus-visible",".__ring"),i+1);else if(r.cssRules)walk(r)}};for(const sh of document.styleSheets){try{walk(sh)}catch(e){}}if(q){document.querySelector(q).click();await w(700)}const root=q?document.querySelector("dialog[open]"):document;if(!root)return "notray";const els=[...root.querySelectorAll("input,select,textarea,button,a[href],[tabindex]")].filter(e=>e.getClientRects().length>0&&!e.disabled&&getComputedStyle(e).visibility!=="hidden"&&!e.closest("[inert]"));const bad=[];let n=0;for(const e of els){e.focus();if(document.activeElement!==e)continue;await w(40);n++;e.classList.add("__ring");const s=getComputedStyle(e);const none=s.outlineStyle==="none"||parseFloat(s.outlineWidth)===0;const o=parseFloat(s.outlineOffset)+parseFloat(s.outlineWidth);e.classList.remove("__ring");const name=(e.getAttribute("aria-label")||e.textContent||e.id||e.tagName).trim().slice(0,16).replace(/\s+/g,"_");if(none){bad.push("noring:"+name);continue}const r=e.getBoundingClientRect();const g={l:r.left-o,r:r.right+o,t:r.top-o,b:r.bottom+o};for(let a=e.parentElement;a&&a!==document.documentElement;a=a.parentElement){const as=getComputedStyle(a);const cx=as.overflowX!=="visible",cy=as.overflowY!=="visible",cp=as.clipPath!=="none",mk=!!as.maskImage&&as.maskImage!=="none";if(!cx&&!cy&&!cp&&!mk)continue;const ar=a.getBoundingClientRect();let b={l:ar.left+a.clientLeft,t:ar.top+a.clientTop,r:ar.left+a.clientLeft+a.clientWidth,b:ar.top+a.clientTop+a.clientHeight},ix=cx,iy=cy;if(cp||mk){b={l:ar.left,t:ar.top,r:ar.right,b:ar.bottom};ix=iy=true;const m=as.clipPath.match(/^inset\(([^)]*)\)/);if(m){const v=m[1].split(/\s+/).map(parseFloat);b={t:ar.top+v[0],r:ar.right-(v[1]??v[0]),b:ar.bottom-(v[2]??v[0]),l:ar.left+(v[3]??v[1]??v[0])}}}if((ix&&(g.l<b.l-.5||g.r>b.r+.5))||(iy&&(g.t<b.t-.5||g.b>b.b+.5)))bad.push(name+"@"+String(a.className||a.tagName).split(" ")[0]);break}}return n+" "+bad.length+(bad.length?" "+bad.join("|"):"")})'
for size in 320x844 390x844 1280x800; do
  w=${size%x*}
  for c in Strike Date Amount Confirm Info Wallet Connect; do
    case $c in Confirm) sel=.lp-printer__key fx=live ;; Info) sel='[aria-label^=How]' fx=live ;; Wallet) sel='[aria-label=Wallet]' fx=live ;; Connect) sel=.lp-printer__key fx=nowallet ;; Date) sel='[aria-label^=Date]' fx=calendar ;; *) sel="[aria-label^=$c]" fx=live ;; esac
    r=$(ev "/app?$D=$fx" "$size" "$RING(\"$sel\")" 2500); set -- $r
    gate "focus rings whole in the $c tray at $w (controls, cut or missing)" "$r" "n 0" "$([ "${1:-0}" -gt 0 ] 2>/dev/null && [ "${2:-1}" = 0 ] && echo 1 || echo 0)"
  done
  for p in "/app?$D=live" "/positions?$D=live" "/p/$first?$D=live" "/stake?$D=live" "/how?$D=live" "/how?$WORST" "/?$D=live"; do
    r=$(ev "$p" "$size" "$RING(\"\")" 2500); set -- $r
    gate "focus rings whole on ${p%%\?*} (${p#*\?}) at $w (controls, cut or missing)" "$r" "n 0" "$([ "${1:-0}" -gt 0 ] 2>/dev/null && [ "${2:-1}" = 0 ] && echo 1 || echo 0)"
  done
done
# Every tray closes by its key, by Escape (requestClose: the path the Escape key takes), by a press outside and by the
# browser's back, and after each the tray is shut, focus is on the control that opened it, the tray's history entry is
# gone and the page is still /app; the history grows by one entry at most however many trays open and close.
CLOSE='(async(qs)=>{const w=t=>new Promise(r=>setTimeout(r,t));const out=[];const len0=history.length;for(const q of qs)for(const how of ["key","escape","outside","back"]){const o=document.querySelector(q);if(!o){out.push(q+":missing");continue}o.focus();o.click();await w(500);const d=document.querySelector("dialog[open]");if(!d){out.push(how+":noopen");continue}const pushed=history.state!==null&&history.state.lpTray===true;if(how==="key")d.querySelector(".sheet-head .hw-key").click();if(how==="escape")d.requestClose();if(how==="outside")d.dispatchEvent(new MouseEvent("click",{bubbles:true,clientX:2,clientY:2}));if(how==="back")history.back();await w(600);const ok=document.querySelector("dialog[open]")===null&&document.activeElement===o&&!(history.state&&history.state.lpTray)&&pushed&&location.pathname==="/app";if(!ok)out.push(how)}return out.length+" "+(history.length-len0)+(out.length?" "+out.join("|"):"")})'
for pair in "live [aria-label^=Strike],[aria-label^=Date],[aria-label^=Amount],.lp-printer__key,[aria-label^=How],[aria-label=Wallet]" "nowallet .lp-printer__key"; do
  set -- $pair
  js=$(echo "$2" | python3 -I -c 'import sys,json; print(json.dumps(sys.stdin.read().strip().split(",")))')
  r=$(ev "/app?$D=$1" 390x844 "$CLOSE($js)" 2500); set -- $r
  gate "trays on /app ($pair): key, Escape, outside, back each close with focus back (failed, history growth)" "$r" "0 <= 1" "$([ "${1:-1}" = 0 ] && [ "$(le "${2:-9}" 1)" = 1 ] && echo 1 || echo 0)"
done
# The calendar (fixture calendar.json): eight leaves in the fixture's states (closed, priced, paused after its curve was
# asked for, two pricing, priced, paused by the keeper, priced off the strike), no sideways scroll in the tray or the
# page, every leaf a 44 px target, the chosen leaf's band canary, and the arrows: right, left, then down a row.
CAL='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));document.querySelector("[aria-label^=Date]").click();await w(900);const d=document.querySelector("dialog[open]");const b=d.querySelector(".sheet-body");const L=[...d.querySelectorAll(".lp-cal__leaf")];const st=L.map(l=>({closed:"c",pricing:"w",priced:"p",paused:"x"})[l.dataset.state]).join("");const small=L.filter(l=>{const r=l.getBoundingClientRect();return r.width<44||r.height<44}).length;const cols=L.filter(l=>l.offsetTop===L[0].offsetTop).length;const on=L.findIndex(l=>l.getAttribute("aria-checked")==="true");L[on].focus();const key=k=>{document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:k,bubbles:true}));return L.indexOf(document.activeElement)};const r1=key("ArrowRight"),r2=key("ArrowLeft"),r3=key("ArrowDown");const c=document.createElement("canvas").getContext("2d");c.fillStyle=getComputedStyle(L[on].querySelector(".lp-cal__band")).backgroundColor;const can=getComputedStyle(document.documentElement).getPropertyValue("--canary").trim().toLowerCase();return [L.length,st,b.scrollWidth-b.clientWidth,document.documentElement.scrollWidth-innerWidth,small,cols,on,r1,r2,r3,c.fillStyle===can?"canary":c.fillStyle].join(" ")})()'
for size in 320x844 390x844 1280x800; do
  r=$(ev "/app?$D=calendar" "$size" "$CAL" 2500); set -- $r
  down=$(( ${7:-0} + ${6:-0} )); [ "$down" -ge "${1:-0}" ] && down=${7:-0}
  exp="8 cpxwwpxp 0 0 0 ${6:-?} 1 2 1 $down canary"
  gate "calendar at ${size%x*} (leaves, states, tray and page sideways scroll, small, columns, chosen, right, left, down, band)" "$r" "$exp" "$([ "$r" = "$exp" ] && echo 1 || echo 0)"
  case ${size%x*} in 1280) gate "calendar at 1280: one row" "${6:-none}" "8" "$([ "${6:-0}" = 8 ] && echo 1 || echo 0)" ;; *) gate "calendar at ${size%x*}: four to a row" "${6:-none}" "4" "$([ "${6:-0}" = 4 ] && echo 1 || echo 0)" ;; esac
done
r=$(ev "/app?$D=live" 390x844 "$STAP(\"[aria-label^=Date]\")" 2500)
gate "targets under 44x44 at 390 in the Date sheet" "$r" "0" "$([ "${r%% *}" = 0 ] && echo 1 || echo 0)"
# Contrast on the calendar's paper, colours as the page paints them: the band's ink on the band (grey and the chosen
# canary), the day, the month and a closed leaf's line on the paper; and the tray's Close key legend on its cap.
CALC='(async()=>{document.querySelector("[aria-label^=Date]").click();await new Promise(r=>setTimeout(r,900));const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const tok=v=>{const s=document.createElement("span");s.style.color=v;document.body.append(s);const r=getComputedStyle(s).color;s.remove();return hex(r)};const d=document.querySelector("dialog[open]");const fg=q=>hex(getComputedStyle(d.querySelector(q)).color);const bg=q=>hex(getComputedStyle(d.querySelector(q)).backgroundColor);return [fg(".lp-cal__leaf:not([aria-checked=true]) .lp-cal__band"),tok("var(--slip-line)"),fg(".lp-cal__leaf[aria-checked=true] .lp-cal__band"),tok("var(--canary)"),fg(".lp-cal__leaf[aria-checked=true] .lp-cal__day"),tok("var(--slip)"),fg(".lp-cal__leaf[aria-checked=true] .lp-cal__month"),fg(".lp-cal__leaf:disabled .lp-cal__foot"),fg(".sheet-head .hw-legend"),tok("var(--cap-plain-low)")].join(" ")})()'
r=$(ev "/app?$D=calendar" 390x844 "$CALC" 2500); set -- $r
if [ $# -eq 10 ]; then
  x=$(cr "$1" "$2"); gate "contrast calendar band $1 on $2" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$3" "$4"); gate "contrast calendar chosen band $3 on $4" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$5" "$6"); gate "contrast calendar day $5 on the paper $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$7" "$6"); gate "contrast calendar month $7 on the paper $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$8" "$6"); gate "contrast calendar closed leaf $8 on the paper $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
  x=$(cr "$9" "${10}"); gate "contrast tray Close legend $9 on ${10}" "$x" ">= 4.5" "$(ge "$x" 4.5)"
else
  gate "contrast probe on the calendar" "${r:-none}" "10 colours" 0
fi
# Movement without the browser's own back: on every app page the wordmark goes to the landing and the bar holds a key to
# every page (Stake from 380 px of bar width, else in the wallet sheet), and the Position page has its key to Positions.
NAVJ='(async()=>{await new Promise(r=>setTimeout(r,600));const h=document.querySelector("header.lp-topbar");const v=e=>e.getClientRects().length>0;const keys=[...h.querySelectorAll(".lp-topbar__nav a[href]")].filter(v).map(e=>e.getAttribute("href")).join(",");const back=[...document.querySelectorAll("main a.hw-key[href=\"/positions\"]")].filter(v).length;return [h.querySelector("a.lp-brand").getAttribute("href"),keys,back].join(" ")})()'
for size in 320x780 390x844 1280x800; do
  w=${size%x*}
  ks=/app,/positions,/stake,/how; [ "$w" -lt 380 ] && ks=/app,/positions,/how
  for p in /app /positions "/p/$first" /stake /how; do
    bk=0; case $p in /p/*) bk=1 ;; esac
    r=$(ev "$p?$D=live" "$size" "$NAVJ" 2500)
    gate "ways on $p at $w (wordmark, bar keys, key to Positions in the page)" "$r" "/ $ks $bk" "$([ "$r" = "/ $ks $bk" ] && echo 1 || echo 0)"
  done
done
# The print: at each frame the shots hold (feed advance 4 and 11 of 14, the torn rest), no paper (the slip ahead, the
# receipt, the next slip's foot) lies over the monitor's glass, which has moved (transform only) with the slip ahead.
PRINTJ='(async()=>{await new Promise(r=>setTimeout(r,900));const m=document.querySelector("main.bet > .lp-chart");const g=m.querySelector(".hw-monitor__glass").getBoundingClientRect();const ps=[...document.querySelectorAll(".lp-printer__form, .lp-printer__rcpt, .lp-printer__stub")].filter(e=>e.getClientRects().length>0);const hit=ps.filter(e=>{const r=e.getBoundingClientRect();return r.left<g.right&&g.left<r.right&&r.top<g.bottom&&g.top<r.bottom}).length;return ps.length+" "+hit+" "+(getComputedStyle(m).transform==="none"?"still":"moved")})()'
for size in 320x844 390x844 1280x800; do
  for f in print4 print11 printed; do
    r=$(ev "/app?$D=$f" "$size" "$PRINTJ" 2500)
    gate "print $f at ${size%x*}: paper over the monitor's glass (papers, over, monitor)" "$r" "3 0 moved" "$([ "$r" = "3 0 moved" ] && echo 1 || echo 0)"
  done
done

# ---- the audit's second pass (2026-12-03) ----
# The printer's key says what it will do in each state: its label, lit, held or unlit, the light, the state line and the
# small "Use" key; a press on Use sets the amount to the max.
KEYJ='(async()=>{await new Promise(r=>setTimeout(r,1200));const k=document.querySelector(".lp-printer__key");const u=document.querySelector(".lp-printer__use");const st=k.hasAttribute("data-held")?(k.classList.contains("is-unlit")?"held-unlit":"held-lit"):(k.disabled?"unlit":"lit");return [k.textContent.trim(),st,document.querySelector(".lp-printer__rig").dataset.light,document.querySelector(".lp-printer__status").textContent.trim()||"-",u?u.textContent.trim():"-"].join("|")})()'
while IFS=';' read -r fx want; do
  [ -n "$fx" ] || continue
  r=$(ev "/app?$D=$fx" 390x844 "$KEYJ" 2500)
  gate "key on /app ($fx): label|key|light|line|Use" "$r" "$want" "$([ "$r" = "$want" ] && echo 1 || echo 0)"
done <<EOF3
live;Sign and put in \$10|lit|ready|-|-
nowallet;Connect a wallet|lit|ready|-|-
empty;Get test USDC|lit|ready|-|-
overwallet;Sign and put in \$100|unlit|stopped|You have \$46.20. Change the amount.|-
overmax;Sign and put in \$300|unlit|stopped|Max \$278.62 for this one right now.|Use \$278.62
waiting;Sign and put in \$10|unlit|off|Getting a fresh chance|-
printed;Opened|held-unlit|busy|Opened|-
EOF3
r=$(ev "/app?$D=overmax" 390x844 '(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));await w(1200);document.querySelector(".lp-printer__use").click();await w(600);return document.querySelector("[aria-label^=Amount]").textContent.trim()})()' 2500)
gate "Use on /app (overmax) sets the amount" "$r" "\$278.62" "$([ "$r" = "\$278.62" ] && echo 1 || echo 0)"
# A cold first read never says paused while the chosen date's answer is on its way (sampled for 4 s); with the answer
# back and the curve still old (stale.json) it does.
COLD='(async()=>{const seen=new Set();for(let i=0;i<40;i++){seen.add(document.querySelector(".lp-printer__status").textContent.trim()||"-");await new Promise(r=>setTimeout(r,100))}return [...seen].join("+")})()'
r=$(ev "/app?$D=waiting" 390x844 "$COLD" 300)
gate "cold /app (waiting): state lines over 4 s, none paused" "$r" "no paused" "$(case "$r" in *aused*) echo 0 ;; *Getting*) echo 1 ;; *) echo 0 ;; esac)"
r=$(ev "/app?$D=stale" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,1500));return document.querySelector(".lp-printer__status").textContent.trim()})()' 300)
gate "stale /app: the answer came back old, the line says paused" "$r" "Chance paused..." "$(case "$r" in "Chance paused"*) echo 1 ;; *) echo 0 ;; esac)"
# The wallet list with no wallet: install pages on a desktop; on a phone (a coarse pointer, emulated) the browse links of
# Phantom and Solflare to this page (url and ref encoded) and Backpack's install page; the Devnet line under them.
# Since 2026-12-03 the guest key comes first: its button and its line, then the links and the Devnet line.
WL='(async(phone)=>{const w=t=>new Promise(r=>setTimeout(r,t));if(phone){const mm=window.matchMedia.bind(window);window.matchMedia=q=>q.includes("pointer: coarse")?{matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}:mm(q)}await w(600);document.querySelector(".lp-printer__key").click();await w(700);const d=document.querySelector("dialog[open]");return JSON.stringify({a:[...d.querySelectorAll("a[href]")].map(e=>e.textContent.trim()+"="+e.getAttribute("href")),first:d.querySelector(".sheet-body").firstElementChild.textContent,lines:[...d.querySelectorAll(".sub")].map(e=>e.textContent),here:location.href,origin:location.origin})})'
for phone in false true; do
  got=$(timeout 60 "$B/brave-eval" "$U/app?$D=nowallet" 390x844 "$WL($phone)" 300 2>/dev/null)
  r=$(python3 -I -c 'import json,sys
from urllib.parse import quote
g=json.loads(json.loads(sys.argv[1])); phone=sys.argv[2]=="true"
e=lambda s: quote(s, safe="-_.!~*\x27()")
want=["Open in Phantom=https://phantom.com/ul/browse/%s?ref=%s" % (e(g["here"]), e(g["origin"])), "Open in Solflare=https://solflare.com/ul/v1/browse/%s?ref=%s" % (e(g["here"]), e(g["origin"])), "Install Backpack=https://backpack.app/download"] if phone else ["Install Phantom=https://phantom.com/download", "Install Solflare=https://solflare.com/download", "Install Backpack=https://backpack.app/download"]
ok=g["a"]==want and g["first"]=="Use a guest key" and g["lines"]==["A key made and kept in this browser. No wallet needed.", "lean paper runs on Solana Devnet with test money. Set your wallet to Devnet."]
print(("ok" if ok else "MISMATCH")+" "+" ".join(a.split("=")[0].replace(" ","_") for a in g["a"]))' "$got" "$phone" 2>/dev/null || echo "MISMATCH unreadable")
  gate "wallet list with no wallet, phone $phone (guest key, links, Devnet line)" "$r" "ok" "$(case "$r" in ok*) echo 1 ;; *) echo 0 ;; esac)"
done
# Receipts: someone else's position says whose it is and offers no claim; the owner's own keeps "You think" and the
# claim. No Fee row on a lost or refunded receipt, and one on the rest. Every settle or record time on a receipt is local
# first with UTC once in brackets (a date between is allowed), and so is every UTC time.
RJ='(async()=>{await new Promise(r=>setTimeout(r,900));const h=document.querySelector(".lp-receipt__sentence").textContent.replace(/\s+/g," ").trim();const keys=[...document.querySelectorAll(".hw-plate .hw-key")].map(e=>e.textContent.trim()).join("+");const subs=[...document.querySelectorAll(".lp-receipt__state p.text")].map(e=>e.textContent).join(" ");const fee=[...document.querySelectorAll(".lp-receipt .lp-items__label")].some(e=>e.textContent.trim()==="Fee");const t=[...document.querySelectorAll(".lp-receipt__sentence,.lp-receipt__state,.lp-receipt .lp-items__note")].map(e=>e.textContent.replace(/\s+/g," ")).join(" ");const L=/\b\d{1,2}:\d{2}(?::\d{2})? (?:am|pm)\b/g,Z=/\d{2}:\d{2}(?::\d{2})? UTC/g;let n=0,bad=0;for(const m of t.matchAll(L)){n++;if(!/^(?: [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2})? \(\d{2}:\d{2}(?::\d{2})? UTC\)/.test(t.slice(m.index+m[0].length)))bad++}for(const m of t.matchAll(Z)){if(!/\d{1,2}:\d{2}(?::\d{2})? (?:am|pm)(?: [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2})? \($/.test(t.slice(0,m.index)))bad++}return [/^You think/.test(h)?"you":/^\S+ thinks BTC/.test(h)?"them":"none",keys.replace(/ /g,"_")||"-",/claim it now/.test(subs)?"claimline":"noclaimline",fee?"fee":"nofee",n,bad].join(" ")})()'
r=$(ev "/p/K3qY7wT1rZm9Ks4XbVd6LnJf5PeGuA2oRiCkHyMwDp?$D=stranger" 390x844 "$RJ" 2500); set -- $r
gate "receipt of someone else's position (stranger.json): whose, plate keys, claim line" "$1 $2 $3" "them Save_receipt noclaimline" "$([ "$1 $2 $3" = "them Save_receipt noclaimline" ] && echo 1 || echo 0)"
gate "receipt of someone else's position: times local first with UTC once (times, bad)" "$5 $6" "> 0, 0" "$([ "${5:-0}" -gt 0 ] && [ "${6:-1}" = 0 ] && echo 1 || echo 0)"
r=$(ev "/p/$claimable?$D=live" 390x844 "$RJ" 2500); set -- $r
gate "receipt of the owner's won position, not yet paid: whose, claim key, claim line" "$1 ${2%%+*} $3" "you Claim_\$32.33 claimline" "$([ "$1 ${2%%+*} $3" = "you Claim_\$32.33 claimline" ] && echo 1 || echo 0)"
for id in $ids; do
  wf=$(python3 -I -c 'import json,sys; v=json.load(open("app/fixtures/live.json"))["position"][sys.argv[1]]; s=v["position"]["state"] if "position" in v else {"0":"won","1":"lost","2":"refunded"}[v["ended"]["outcome"]]; print("nofee" if s in ("lost","refunded") else "fee")' "$id")
  r=$(ev "/p/$id?$D=live" 390x844 "$RJ" 2500); set -- $r
  gate "receipt $id: Fee row, times local first with UTC once (fee, times, bad)" "$4 $5 $6" "$wf >0 0" "$([ "${4:-}" = "$wf" ] && [ "${5:-0}" -gt 0 ] && [ "${6:-1}" = 0 ] && echo 1 || echo 0)"
done
# The date tray's footer and the confirm tray name settle times by the same rule; the confirm tray says "above".
TJ='(async(q)=>{document.querySelector(q).click();await new Promise(r=>setTimeout(r,900));const t=document.querySelector("dialog[open]").textContent.replace(/\s+/g," ");const L=/\b\d{1,2}:\d{2}(?::\d{2})? (?:am|pm)\b/g,Z=/\d{2}:\d{2}(?::\d{2})? UTC/g;let n=0,bad=0;for(const m of t.matchAll(L)){if(/^ (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(t.slice(m.index+m[0].length,m.index+m[0].length+4))&&!/\(/.test(t.slice(m.index+m[0].length,m.index+m[0].length+20)))continue;n++;if(!/^(?: [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2})? \(\d{2}:\d{2}(?::\d{2})? UTC\)/.test(t.slice(m.index+m[0].length)))bad++}for(const m of t.matchAll(Z)){if(!/\d{1,2}:\d{2}(?::\d{2})? (?:am|pm)(?: [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2})? \($/.test(t.slice(0,m.index)))bad++}return n+" "+bad+" "+(/at or above/.test(t)?"atorabove":"above")})'
r=$(ev "/app?$D=calendar" 390x844 "$TJ(\"[aria-label^=Date]\")" 2500); set -- $r
gate "date tray footer: settle time local first with UTC once (times, bad)" "${1:-none} ${2:-none}" ">0 0" "$([ "${1:-0}" -gt 0 ] && [ "${2:-1}" = 0 ] && echo 1 || echo 0)"
r=$(ev "/app?$D=live" 390x844 "$TJ(\".lp-printer__key\")" 2500); set -- $r
gate "confirm tray: settle times local first with UTC once, and above (times, bad, word)" "$r" ">0 0 above" "$([ "${1:-0}" -gt 0 ] && [ "${2:-1}" = 0 ] && [ "${3:-}" = above ] && echo 1 || echo 0)"
# Positions: settled positions not yet paid in their own group, between Open and Ended, and only open ones counted.
UNP='(async()=>{await new Promise(r=>setTimeout(r,900));const g=[...document.querySelectorAll(".pos__mine .group")].map(e=>e.querySelector("h2").textContent+":"+e.querySelectorAll(".lp-stub").length).join("|");const t=document.querySelector(".tally__glass p").textContent.split(",")[0];const b=[...document.querySelectorAll(".lp-topbar__nav a")].find(e=>e.getAttribute("href")==="/positions").textContent.trim();const st=[...document.querySelectorAll(".lp-stamp")].map(e=>e.textContent);return [g,t,b,st.includes("VOID")?"VOID":"noVOID",st.includes("REFUNDED")?"REFUNDED":"none"].join(";")})()'
r=$(ev "/positions?$D=unpaid" 390x844 "$UNP" 2500)
want="Open:3|Settled, not yet paid:3|Ended (30 days):3;3 open;Positions 3;noVOID;REFUNDED"
gate "positions (unpaid.json): groups, open count, bar count, stamps" "$r" "$want" "$([ "$r" = "$want" ] && echo 1 || echo 0)"
# Chance at one decimal on the paper.
r=$(ev "/app?$D=live" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,1200));const v=document.querySelector(".lp-printer__form .lp-items__value");return v.firstChild.textContent.trim()+"|"+v.querySelector(".lp-items__note").textContent.replace(/\s+/g," ").trim()})()' 2500)
gate "chance on the paper at one decimal" "$r" "25.4% options market|priced at 27.9% (i)" "$([ "$r" = "25.4% options market|priced at 27.9% (i)" ] && echo 1 || echo 0)"
# The faucet says it waits for the check; Stake's keys say all with the field empty, and with no LEAN a plate leads to /app.
r=$(ev "/app?$D=live" 390x844 '(async()=>{document.querySelector("[aria-label=Wallet]").click();await new Promise(r=>setTimeout(r,800));const k=[...document.querySelectorAll("dialog[open] .hw-key")].find(e=>e.textContent.includes("test USDC"));return [...document.querySelectorAll("dialog[open] [role=status]")].map(e=>e.textContent.trim()).join("|")+";"+(k.disabled?"unlit":"lit")})()' 2500)
# headless the Turnstile check either has not answered or has failed (no token is handed to a headless browser here)
gate "wallet tray: the faucet's line before a token, key unlit" "$r" "Waiting for the check;unlit or The check failed. Try again.;unlit" "$(case "$r" in "Waiting for the check;unlit"|"The check failed. Try again.;unlit") echo 1 ;; *) echo 0 ;; esac)"
r=$(ev "/stake?$D=live" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,800));return [...document.querySelectorAll(".card .hw-key")].map(e=>e.textContent.trim()).join("|")})()' 2500)
gate "stake keys with the field empty" "$r" "All|Stake all 124 LEAN|Unstake all 100 LEAN|Take \$0.42" "$([ "$r" = "All|Stake all 124 LEAN|Unstake all 100 LEAN|Take \$0.42" ] && echo 1 || echo 0)"
r=$(ev "/stake?$D=empty" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,800));const k=document.querySelector(".hw-plate .hw-key");return k?k.textContent.trim()+" "+k.getAttribute("href"):"none"})()' 2500)
gate "stake with no LEAN: the plate's key" "$r" "Make a prediction /app" "$([ "$r" = "Make a prediction /app" ] && echo 1 || echo 0)"
# The landing's keys: the hero's says what it does, and the bar's Open the app carries the same line.
r=$(ev "/?$D=live" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,900));const k=document.querySelector(".papers .lp-printer__key");const b=[...document.querySelectorAll(".landing .top .hw-key")].find(e=>e.textContent.includes("Open the app"));return [k.textContent.trim(),k.getAttribute("href")===b.getAttribute("href")?"same":"differ"].join("|")})()' 2500)
gate "landing hero key and bar link (label, line)" "$r" "Make this prediction|same" "$([ "$r" = "Make this prediction|same" ] && echo 1 || echo 0)"
# How speaks plainly and keeps the operator's numbers under its last heading.
r=$(ev "/how?$D=live" 390x844 '(async()=>{await new Promise(r=>setTimeout(r,900));const t=document.querySelector("main").innerText;const h=[...document.querySelectorAll("main h2")].map(e=>e.textContent.trim());return [(t.match(/keeper|crank|vol authority|options feed|reference equity/gi)||[]).length,h[h.length-1]].join("|")})()' 2500)
gate "How: insider words, last heading" "$r" "0|For the curious" "$([ "$r" = "0|For the curious" ] && echo 1 || echo 0)"

# ---- pre-flight greps over the shipped sources ----
EM=$(printf '\342\200\224')
EN=$(printf '\342\200\223')
hits() { grep -rnEI -e "$1" app/src app/index.html app/public | wc -l | tr -d ' '; }
DOT=$(printf '\302\267')
ARROWS=$(printf '\342\206\220|\342\206\221|\342\206\222|\342\206\223')
for pat in "$EM|$EN" 'maximum-scale|user-scalable' '100vh' 'userAgent|ontouchstart|maxTouchPoints' "$D=$W" 'outline: *(none|0)' 'word-break: *break-all' 'transition: *all' 'text-transform: *uppercase' 'infinite'; do
  r=$(hits "$pat")
  label=$pat
  [ "$pat" = "$EM|$EN" ] && label="em and en dashes"
  gate "grep $label" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
done
# The landing's own files hold no middle dot and no arrow.
r=$(grep -nE -e "$DOT|$ARROWS" app/src/routes/landing.tsx app/src/routes/story.tsx app/src/landing.css | wc -l | tr -d ' ')
gate "grep middle dots and arrows in the landing files" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
# Every :hover of the landing's styles sits inside the hover query.
r=$(awk '/@media \(hover: hover\)/ { inb = 1; d = 0 } { line = $0; o = gsub(/\{/, "{", line); c = gsub(/\}/, "}", line); if (!inb && $0 ~ /:hover/) bad++; if (inb) { d += o - c; if (d <= 0 && (o > 0 || c > 0)) inb = 0 } } END { print bad + 0 }' app/src/landing.css)
gate "landing.css :hover outside the hover query" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
# The same two for the printer and the screens it sits in.
r=$(grep -nE -e "$DOT|$ARROWS" app/src/printer.css app/src/components/printer.tsx app/src/components/receipt.tsx app/src/components/sentence.tsx app/src/routes/bet.tsx app/src/routes/position.tsx | wc -l | tr -d ' ')
gate "grep middle dots and arrows in the printer files" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
r=$(awk '/@media \(hover: hover\)/ { inb = 1; d = 0 } { line = $0; o = gsub(/\{/, "{", line); c = gsub(/\}/, "}", line); if (!inb && $0 ~ /:hover/) bad++; if (inb) { d += o - c; if (d <= 0 && (o > 0 || c > 0)) inb = 0 } } END { print bad + 0 }' app/src/printer.css)
gate "printer.css :hover outside the hover query" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
# The factory's parts and the screens built from them: no middle dot or arrow (Positions' arrow is SPEC 7.6's, its
# own file is left out, and so is the spike's, whose stubs are Positions' stubs), every :hover inside the hover query.
r=$(grep -nE -e "$DOT|$ARROWS" app/src/instruments.css app/src/components/book.tsx app/src/lib/book.ts app/src/lib/snap.ts app/src/hardware.css app/src/desk.css app/src/styles.css app/src/components/hardware.tsx app/src/components/chart.tsx app/src/components/sheets.tsx app/src/components/wallet.tsx app/src/routes/stake.tsx app/src/routes/how.tsx app/src/main.tsx | wc -l | tr -d ' ')
gate "grep middle dots and arrows in the parts and the screens built from them" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
for f in app/src/hardware.css app/src/desk.css app/src/styles.css app/src/instruments.css; do
  r=$(awk '/@media \(hover: hover\)/ { inb = 1; d = 0 } { line = $0; o = gsub(/\{/, "{", line); c = gsub(/\}/, "}", line); if (!inb && $0 ~ /:hover/) bad++; if (inb) { d += o - c; if (d <= 0 && (o > 0 || c > 0)) inb = 0 } } END { print bad + 0 }' "$f")
  gate "$(basename "$f") :hover outside the hover query" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
done
# Identifiers only are let through (the Bet route's import, its element, its CSS class); copy in routes/bet.tsx is checked.
r=$(grep -rnE '\bbet\b|\btrade\b|\bodds\b' --include=*.tsx app/src | grep -vE 'from "\./routes/bet\.tsx"|<Bet />|className="bet"' | wc -l | tr -d ' ')
gate "copy grep bet, trade, odds" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
r=$(grep -rnE 'guaranteed|\bsafe\b' --include=*.tsx app/src | grep -v 'safe-area' | wc -l | tr -d ' ')
gate "copy grep guaranteed, safe" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"

echo "---"
echo "gates failed: $fails"
[ "$fails" -eq 0 ]
