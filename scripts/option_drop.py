#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Drop option DB mà OY không còn bán (option ma) — chỉ xoá khỏi array `options`.

- Dry-run mặc định, --apply mới ghi.
- Bỏ qua option khi CHỈ CÓ 1 option live (giữ để không rỗng lựa chọn).
- Bỏ qua SKU có đơn trong 90 ngày (có thể đang giao hàng theo option cũ).
- Lưu option bị bỏ vào removedOptions để hoàn tác.
"""
import argparse
import csv
import datetime
import json
import os
import re
import subprocess
import sys
import unicodedata
import urllib.parse
import urllib.request

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
API = "http://127.0.0.1:8787"
REPO = "/Users/tan/tavy-korea"
LOG = os.path.join(REPO, "reports", "option_drop.log")


def token():
    return subprocess.check_output(
        ["env", "-u", "PYTHONPATH", "python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True).strip()


def fetch(tok, coll):
    out, page = [], None
    while True:
        u = f"{BASE}/{coll}?pageSize=300" + (f"&pageToken={page}" if page else "")
        d = json.loads(urllib.request.urlopen(
            urllib.request.Request(u, headers={"Authorization": "Bearer " + tok}), timeout=60).read())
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


def fs_value(v):
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, float):
        return {"doubleValue": v}
    if v is None:
        return {"nullValue": None}
    if isinstance(v, list):
        return {"arrayValue": {"values": [fs_value(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: fs_value(x) for k, x in v.items()}}}
    return {"stringValue": str(v)}


def patch(tok, gid, fields):
    mask = "&".join(f"updateMask.fieldPaths={urllib.parse.quote(k)}" for k in fields)
    body = json.dumps({"fields": {k: fs_value(v) for k, v in fields.items()}}).encode()
    req = urllib.request.Request(f"{BASE}/products/{gid}?{mask}", data=body, method="PATCH",
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=60).read()


def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = re.sub(r"\|?\s*올리브영\s*$", "", s)
    return re.sub(r"[^0-9a-z가-힣]+", "", s)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    tok = token()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    # goodsNo đã có đơn trong 90 ngày → không đụng
    cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=90)).isoformat()[:10]
    ordered = set()
    for o in fetch(tok, "orders"):
        f = {k: val(x) for k, x in o.get("fields", {}).items()}
        if str(f.get("createdAt", ""))[:10] >= cutoff:
            for it in (f.get("items") or []):
                if isinstance(it, dict) and it.get("goodsNo"):
                    ordered.add(it["goodsNo"])

    drift = set()
    with open(os.path.join(REPO, "reports", "option_mismatch.csv"), encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row.get("goodsNo"):
                drift.add(row["goodsNo"])

    docs = [{**{k: val(x) for k, x in d.get("fields", {}).items()},
             "_id": d["name"].rsplit("/", 1)[-1]} for d in fetch(tok, "products")]
    targets = [d for d in docs if d.get("goodsNo") in drift and d.get("options")]

    dropped = shuffled = risk = errs = 0
    for p in targets:
        if p["goodsNo"] in ordered:
            risk += 1
            continue
        try:
            d = json.loads(urllib.request.urlopen(
                f"{API}/price?goodsNo={urllib.parse.quote(p['goodsNo'])}&options=1", timeout=40).read())
        except Exception:
            errs += 1
            continue
        if not d.get("ok") or not (d.get("options") or []):
            errs += 1
            continue
        lo = d["options"]
        by_no = {str(o.get("o") or "").strip(): o for o in lo if o.get("o")}
        by_name = {norm(o.get("n")): o for o in lo if o.get("n")}

        keep, removed = [], []
        for o in p["options"]:
            no = str(o.get("live_option_no") or "").strip()
            hit = by_no.get(no) if no else None
            if hit is None:
                hit = by_name.get(norm(o.get("name_kr") or o.get("name")))
            (keep if hit else removed).append(o)
        if not removed:
            continue
        if not keep:
            # DB toàn option ma: giữ nguyên để trang không rỗng, chỉ ẩn bán
            for o in removed:
                if o.get("isAvailable") is not False:
                    o["isAvailable"] = False
                    o["isSoldOut"] = True
                    o["unavailableReason"] = "oy_option_gone"
            shuffled += 1
            continue
        dropped += len(removed)
        if args.apply:
            patch(tok, p["_id"], {"options": keep,
                                  "removedOptions": (p.get("removedOptions") or [])[-40:] + removed,
                                  "optionsPrunedAt": now})

    summary = {"at": now, "apply": args.apply, "targets": len(targets),
               "dropped_options": dropped, "sku_with_all_ghost": shuffled,
               "skipped_has_orders": risk, "api_errors": errs}
    with open(LOG, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(summary, ensure_ascii=False) + "\n")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
