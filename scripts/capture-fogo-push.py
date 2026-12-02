# Captures one BTC push from Fogo mainnet as the relay's test fixture (worker/test/fixtures/fogo-push.json): the update
# transaction and the transaction that wrote its encoded VAA as base64 wire bytes, and under `chain` what the tests
# expect, read here independently of the Worker's parser: the price and publish time Fogo's push account stored for that
# push (read while its posted_slot still equals the update's slot), and the pusher's own instructions as the RPC's JSON
# encoding lists them. Reads only. Usage: python3 -I scripts/capture-fogo-push.py worker/test/fixtures/fogo-push.json
import base64, json, struct, sys, time, urllib.request

URL = "https://mainnet.fogo.io"
PDA = "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"
ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58(x):
    n = int.from_bytes(x, "big")
    s = ""
    while n:
        n, r = divmod(n, 58)
        s = ALPH[r] + s
    return "1" * (len(x) - len(x.lstrip(b"\0"))) + s


def b58d(t):
    n = 0
    for c in t:
        n = n * 58 + ALPH.index(c)
    pad = len(t) - len(t.lstrip("1"))
    return b"\0" * pad + n.to_bytes((n.bit_length() + 7) // 8, "big")


def rpc(m, p):
    r = urllib.request.Request(URL, json.dumps({"jsonrpc": "2.0", "id": 1, "method": m, "params": p}).encode(), {"content-type": "application/json", "user-agent": "curl/8"})
    return json.load(urllib.request.urlopen(r, timeout=20))["result"]


def gtx(sig, enc):
    for _ in range(10):
        t = rpc("getTransaction", [sig, {"encoding": enc, "maxSupportedTransactionVersion": 0, "commitment": "confirmed"}])
        if t is not None:
            return t
        time.sleep(1.5)
    raise SystemExit("transaction not served: " + sig)


def keys_of(raw):
    # legacy wire format: compact sig count, sigs, header (3), compact key count, keys
    n = raw[0]
    o = 1 + 64 * n + 3
    k = raw[o]
    o += 1
    return [b58(raw[o + 32 * i : o + 32 * i + 32]) for i in range(k)]


for attempt in range(40):
    sigs = rpc("getSignaturesForAddress", [PDA, {"limit": 3}])
    acct = rpc("getAccountInfo", [PDA, {"encoding": "base64", "commitment": "confirmed"}])["value"]
    b = base64.b64decode(acct["data"][0])
    off = (41 if b[40] == 1 else 42) + 32
    price, conf, expo, pt, ppt, ema, emac, posted = struct.unpack_from("<qQiqqqQQ", b, off)
    hit = [s for s in sigs if s["slot"] == posted and s["err"] is None]
    if not hit:
        time.sleep(4)
        continue
    upd = gtx(hit[0]["signature"], "base64")
    upd_json = gtx(hit[0]["signature"], "json")
    msg = upd_json["transaction"]["message"]
    ix = next(i for i in msg["instructions"] if PDA in [msg["accountKeys"][a] for a in i["accounts"]])
    accts = [msg["accountKeys"][a] for a in ix["accounts"]]
    vaa_key = accts[2]
    vsigs = rpc("getSignaturesForAddress", [vaa_key, {"limit": 20}])
    vaa_tx = None
    for s in reversed(vsigs):
        t = gtx(s["signature"], "json")
        if any("WriteEncodedVaa" in l for l in t["meta"]["logMessages"]):
            vaa_tx = gtx(s["signature"], "base64")
            vmsg = t["transaction"]["message"]
            break
    assert vaa_tx is not None
    # the system createAccount in the VAA transaction: u32 kind 0, u64 lamports, u64 space, owner
    create = next(i for i in vmsg["instructions"] if vmsg["accountKeys"][i["programIdIndex"]] == "11111111111111111111111111111111")
    worm = [i for i in vmsg["instructions"] if vmsg["accountKeys"][i["programIdIndex"]] == "HDwcJBJXjL9FpJ7UBsYBtaDjsBUhuLCUYoz3zr8SWWaQ"]
    assert [len(i["accounts"]) for i in worm] == [2, 2, 3], "expected init, write, verify"
    out = {
        "note": "Fogo mainnet, captured by scripts/capture-fogo-push.py; the values under chain are the chain's and the pusher's own",
        "update_signature": hit[0]["signature"],
        "update_tx": upd["transaction"][0],
        "vaa_tx": vaa_tx["transaction"][0],
        "chain": {
            "push_account_price": str(price),
            "push_account_conf": str(conf),
            "push_account_expo": expo,
            "push_account_publish_time": str(pt),
            "push_account_posted_slot": posted,
            "update_ix_accounts": accts,
            "update_ix_data": b58d(ix["data"]).hex(),
            "vaa_ix_data": [b58d(i["data"]).hex() for i in worm],
            "vaa_account_space": None,
            "guardian_set": vmsg["accountKeys"][worm[2]["accounts"][2]],
        },
    }
    cd = b58d(create["data"])
    kind, lam, space = struct.unpack_from("<IQQ", cd, 0)
    assert kind == 0 and b58(cd[20:52]) == "HDwcJBJXjL9FpJ7UBsYBtaDjsBUhuLCUYoz3zr8SWWaQ"
    out["chain"]["vaa_account_space"] = space
    assert out["chain"]["vaa_account_space"] is not None
    json.dump(out, open(sys.argv[1], "w"), indent=1)
    print("captured", hit[0]["signature"][:16], "slot", posted, "price", price * 10**expo, "publish", pt, "vaa space", out["chain"]["vaa_account_space"], "update accounts", [a[:8] for a in accts])
    sys.exit(0)
print("no push seen whose slot the account still holds")
sys.exit(1)
