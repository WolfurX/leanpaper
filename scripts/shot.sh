#!/bin/sh
# M5's screenshots and ui-craft gates (SPEC 7.11, 8 M5): every 7.2 and 7.5 state at 390, 1280 and 320 (the Bet screen at /app,
# the landing at / in the live and the empty-market fixture, and since the skeuomorphic site pass the app's other screens
# with their drawn objects, the sheets as trays and the landing's line carried into /app) through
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

ids=$(python3 -I -c 'import json; print(" ".join(json.load(open("app/fixtures/live.json"))["position"]))')
wid=$(python3 -I -c 'import json; print(next(iter(json.load(open("app/fixtures/worst.json"))["position"])))')
rm -f "$OUT"/*.png
for w in 390 1280 320; do
  for s in live spotstale stale keeper paused closed offband overmax nowallet loading empty; do shot "bet-$s" "/app?$D=$s" "$w"; done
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
  for s in live empty-market unlisted loading; do lshot "landing-$s" "/?$D=$s" "$w"; hshot "landing-hero-$s" "/?$D=$s" "$w"; done
  shot how-live "/how?$D=live" "$w"
  shot how-worst "/how?$WORST" "$w"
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
first=$(echo $ids | cut -d' ' -f1)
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
for fx in live empty-market unlisted loading; do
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
HERO='(async()=>{await new Promise(r=>setTimeout(r,800));const q=s=>document.querySelector(s).getBoundingClientRect();const k=q(".papers .lp-printer__key"),p=q(".pitch"),m=q(".papers .lp-printer__rig"),l=q(".story .in"),g=q(".papers .lp-printer__glass"),f=q(".papers");return [Math.round(k.height),Math.round(k.bottom-p.bottom),innerHeight,Math.round(m.left-p.right),Math.round(Math.abs(m.bottom-l.top)),Math.round(f.height),g.height,Math.round(q(".lp-plate .hw-key").height)].join(" ")})()'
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
LCON='(()=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const bg=v=>{const s=document.createElement("span");s.style.background=v;document.body.append(s);const r=getComputedStyle(s).backgroundColor;s.remove();return hex(r)};const fg=q=>hex(getComputedStyle(document.querySelector(q)).color);const o=[fg(".papers .hw-legend"),bg("var(--cap-low)"),fg(".lp-plate .hw-legend"),bg("var(--cap-off)"),fg(".papers .lp-printer__status"),bg("var(--glass-hi)"),bg("var(--desk)")];if(document.querySelector(".meter__head"))o.push(fg(".meter__head span:last-child"),fg(".meter__foot"));return o.join(" ")})()'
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
  x=$(cr "$1" "$4"); gate "contrast landing printer key legend unlit $1 on $4" "$x" ">= 3" "$(ge "$x" 3)"
  x=$(cr "$5" "$6"); gate "contrast landing display state line $5 on $6" "$x" ">= 4.5" "$(ge "$x" 4.5)"
else
  gate "contrast probe on the landing, empty market" "${r:-none}" "7 colours" 0
fi

# The landing's chart: its text is 12 px or more and no two of its labels overlap, right and wrong, at each width.
CHART='(async()=>{const w=t=>new Promise(r=>setTimeout(r,t));const out=[];for(const i of [0,1]){document.querySelectorAll(".switch button")[i].click();await w(300);const t=[...document.querySelectorAll(".story svg text")];const fs=Math.min(...t.map(e=>parseFloat(getComputedStyle(e).fontSize)));const b=t.map(e=>e.getBoundingClientRect());let o=0;for(let a=0;a<b.length;a++)for(let c=a+1;c<b.length;c++){const x=b[a],y=b[c];if(x.left<y.right&&y.left<x.right&&x.top<y.bottom&&y.top<x.bottom)o++}out.push(t.length+" "+fs+" "+o)}return out.join("|")})()'
for size in 320x780 390x844 1280x800; do
  r=$(ev "/?$D=live" "$size" "$CHART" 2500)
  ok=1
  for part in $(echo "$r" | tr ' |' ',\n'); do
    fs=$(echo "$part" | cut -d, -f2); ov=$(echo "$part" | cut -d, -f3)
    [ "$(ge "${fs:-0}" 12)" = 1 ] && [ "${ov:-1}" = 0 ] || ok=0
  done
  gate "landing chart at ${size%x*}: right|wrong (labels, min font px, overlaps)" "$r" ">= 12 px, 0 overlaps" "$ok"
done
r=$(BRAVE_FLAGS=--force-prefers-reduced-motion timeout 60 "$B/brave-eval" "$U/?$D=live" 390x844 'matchMedia("(prefers-reduced-motion: reduce)").matches' 1500 2>/dev/null | tr -d '"')
gate "landing shots run under reduced motion" "$r" "true" "$([ "$r" = true ] && echo 1 || echo 0)"

# The site's other objects, colours as the page paints them. P probes one screen: each pair is a text's colour (a CSS
# selector) or a token (var(...)), then the ground it is read against, always a token: the darkest the cap gets under a
# legend (lit --cap-low, plain --cap-plain-low, unlit --cap-off), the lightest of the glass (--glass-hi), the body's
# plastic (--body) and the lightest of a tray's rim that text can sit on (the body 58% toward --body-hi).
P='(pairs=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});const hex=v=>{c.clearRect(0,0,1,1);c.fillStyle="#000";c.fillStyle=v;c.fillRect(0,0,1,1);return "#"+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,"0")).join("")};const tok=v=>{const s=document.createElement("span");s.style.color=v;document.body.append(s);const r=getComputedStyle(s).color;s.remove();return hex(r)};const col=q=>q.startsWith("var(")||q.startsWith("color-mix(")?tok(q):(e=>e===null?"none":hex(getComputedStyle(e).color))(document.querySelector(q));return pairs.map(([f,b])=>col(f)+","+col(b)).join(" ")})'
TRAY='color-mix(in srgb, var(--body) 58%, var(--body-hi))'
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
$(objc "/positions?$D=live" ".tally__glass p:first-child|var(--glass-hi)|4.5;.tally__glass .hw-dim|var(--glass-hi)|4.5")
$(objc "/app?$D=live" "var(--slip)|$TRAY|4.5;var(--desk-muted)|var(--body)|4.5;var(--canary)|var(--body)|3")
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
# own file is left out), every :hover inside the hover query.
r=$(grep -nE -e "$DOT|$ARROWS" app/src/hardware.css app/src/desk.css app/src/styles.css app/src/components/hardware.tsx app/src/components/sheets.tsx app/src/components/wallet.tsx app/src/routes/stake.tsx app/src/routes/how.tsx app/src/main.tsx | wc -l | tr -d ' ')
gate "grep middle dots and arrows in the parts and the screens built from them" "$r" 0 "$([ "$r" = 0 ] && echo 1 || echo 0)"
for f in app/src/hardware.css app/src/desk.css app/src/styles.css; do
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
