#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Audit read-only toàn hệ thống TAVY → reports/health_baseline.json

Không ghi Firestore, không sửa file catalog. Chỉ đọc + đo.
Dùng cho gate P0/P7: so sánh baseline trước/sau mỗi phase.
"""
import csv
import datetime
import json
import os
import subprocess
import sys
import time
import urllib.request

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
REPO = "/Users/tan/tavy-korea"
OUT = os.path.join(REPO, "reports", "health_baseline.json")
PUBLIC = "https://tavyorder.vercel.app/api/price/health"
LOCAL = "http://127.0.0.1:8787/health"


def token():
    return subprocess.check_output(
        ["env", "-u", "PYTHONPATH", "python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True).strip()


def fetch(tok, coll):
    out, page = [], None
    while True:
        url = f"{BASE}/{coll}?pageSize=300" + (f"&pageToken={page}" if page else "")
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + tok})
        d = json.loads(urllib.request.urlopen(req, timeout=60).read())
        out += d.get("documents", [])
        page = d.get("nextPageToken")
        if not page:
            break
    return out


def val(x):
    if not x:
        return None
    k = next(iter(x))
    v = x[k]
    if k == "arrayValue":
        return [val(i) for i in v.get("values", [])]
    if k == "mapValue":
        return {kk: val(vv) for kk, vv in v.get("fields", {}).items()}
    if k == "integerValue":
        return int(v)
    if k == "doubleValue":
        return float(v)
    if k == "nullValue":
        return None
    return v


def get_json(url, timeout=20):
    t0 = time.time()
    try:
        r = urllib.request.urlopen(url, timeout=timeout)
        return {"ok": True, "status": r.status, "ms": int((time.time() - t0) * 1000),
                "body": json.loads(r.read() or b"{}")}
    except Exception as e:
        return {"ok": False, "error": type(e).__name__ + ": " + str(e)[:120],
                "ms": int((time.time() - t0) * 1000)}


def main():
    now = datetime.datetime.now(datetime.timezone.utc)
    tok = token()
    prods = [{**{k: val(x) for k, x in d.get("fields", {}).items()},
              "_id": d["name"].rsplit("/", 1)[-1]} for d in fetch(tok, "products")]
    cache = [{**{k: val(x) for k, x in d.get("fields", {}).items()}} for d in fetch(tok, "price_cache")]
    orders = [{**{k: val(x) for k, x in d.get("fields", {}).items()}} for d in fetch(tok, "orders")]

    live = [p for p in prods if p.get("status") != "archived"
            and p.get("isActive") is not False and p.get("isPublished") is True]
    selling = [p for p in live if p.get("isSellable") is not False
               and p.get("status") not in ("out_of_stock", "sold_out")]
    paused = [p for p in live if p.get("isSellable") is False]

    dup = {}
    for p in selling:
        g = p.get("goodsNo")
        if g:
            dup[g] = dup.get(g, 0) + 1
    dup = {g: n for g, n in dup.items() if n > 1}

    missing_img = []
    for p in selling:
        im = p.get("productImage") or (p.get("images") or [None])[0] or ""
        if not im:
            missing_img.append(p["_id"])
        elif isinstance(im, str) and im.startswith("/products/") and not os.path.exists(REPO + "/public" + im):
            missing_img.append(p["_id"])

    by_key = {c.get("key"): c for c in cache}
    now_ms = time.time() * 1000
    ages, no_price = [], []
    for p in selling:
        c = by_key.get(f"oy:{p.get('goodsNo')}")
        if not c or not c.get("ok"):
            no_price.append(p["_id"])
            continue
        ts = c.get("updatedAt") or 0
        try:
            ts = float(ts)
        except (TypeError, ValueError):
            ts = 0
        if ts < 1e12:
            ts *= 1000
        ages.append((now_ms - ts) / 1000 if ts else 10 ** 9)
    ages.sort()

    drift_rows = []
    try:
        drift_rows = list(csv.DictReader(open(os.path.join(REPO, "reports", "option_mismatch.csv"))))
    except Exception:
        pass
    drift_live = [r for r in drift_rows if r.get("goodsNo") in {p.get("goodsNo") for p in selling}]

    rank_zero = [p["_id"] for p in selling if p.get("rank") == 0]
    rank_missing = [p["_id"] for p in selling if not p.get("rank")]

    mon_bad = 0
    mon_total = 0
    try:
        for line in open("/tmp/tavy-monitor.log", encoding="utf-8", errors="ignore"):
            if "local={" not in line:
                continue
            mon_total += 1
            if "public= " in line or "public=," in line:
                mon_bad += 1
    except Exception:
        pass

    out = {
        "at": now.isoformat(),
        "catalog": {
            "products": len(prods), "live": len(live), "selling": len(selling),
            "paused": len(paused), "archived": len(prods) - len(live),
            "paused_reasons": {r: sum(1 for p in paused if (p.get("sellableReason") or p.get("status")) == r)
                               for r in {(p.get("sellableReason") or p.get("status")) for p in paused}},
            "dup_goodsNo": len(dup), "missing_image": len(missing_img), "missing_priceVnd":
                sum(1 for p in selling if not p.get("priceVnd")),
        },
        "price": {
            "cache_keys": len(cache),
            "selling_with_price": len(selling) - len(no_price),
            "no_price": len(no_price),
            "age_median_min": round(ages[len(ages) // 2] / 60, 1) if ages else None,
            "age_p95_min": round(ages[int(len(ages) * .95)] / 60, 1) if ages else None,
            "age_max_min": round(ages[-1] / 60, 1) if ages else None,
            "over_150min": sum(1 for a in ages if a > 9000),
        },
        "options": {"drift_rows": len(drift_rows), "drift_selling": len(drift_live),
                    "drift_pct": round(100 * len(drift_live) / max(1, len(selling)), 1)},
        "rank": {"zero": len(rank_zero), "missing": len(rank_missing)},
        "orders": {"total": len(orders),
                   "last7d": sum(1 for o in orders if str(o.get("createdAt", "")) >=
                                 (now - datetime.timedelta(days=7)).isoformat()[:10])},
        "tunnel": {"monitor_checks": mon_total, "public_fail": mon_bad,
                   "fail_pct": round(100 * mon_bad / max(1, mon_total), 2)},
        "endpoints": {"local": get_json(LOCAL), "public": get_json(PUBLIC)},
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(out, open(OUT, "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
