#!/usr/bin/env bash
# usage: probe.sh <label> <url> [curl extra args...]; prints status + parsed times, never the token
label="$1"; url="$2"; shift 2
out=/home/rizki/projects/leanpaper/spike/hermes/out/$label.json
code=$(curl -s -m 30 -o "$out" -w '%{http_code}' "$@" "$url")
python3 -I - "$label" "$code" "$out" <<'PY'
import sys,json
label,code,out=sys.argv[1:4]
raw=open(out,'rb').read()
res={"label":label,"http":code,"bytes":len(raw)}
try:
    j=json.loads(raw)
    p=j.get("parsed") if isinstance(j,dict) else None
    if p:
        r=p[0]; pm=r["price"]
        res.update(publish_time=r["price"]["publish_time"], prev=r.get("metadata",{}).get("prev_publish_time"), price=pm["price"], expo=pm["expo"], conf=pm["conf"], slot=r.get("metadata",{}).get("slot"))
    else:
        res["body"]=raw[:200].decode(errors="replace")
except Exception as e:
    res["body"]=raw[:200].decode(errors="replace")
print(json.dumps(res))
PY
