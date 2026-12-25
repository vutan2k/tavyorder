#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ẩn option DB mà OY không còn bán (option drift), không xoá dữ liệu.

- Dry-run mặc định; --apply mới PATCH Firestore.
- Chỉ xử lý khi price-api trả >=1 option live (tránh wipe khi OY lỗi).
- Option lạ: isAvailable=false, isSoldOut=true, unavailableReason='oy_option_gone'.
- Option quay lại: bỏ 3 field trên (khôi phục bán).
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
API = "http://127.0.0.1:8787"
REPO = "/Users/tan/tavy-korea"
LOG = os.path.join(REPO, "reports", "option_cleanup.log")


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


def live_options(goods_no):
    u = f"{API}/price?goodsNo={urllib.parse.quote(goods_no)}&options=1"
    try:
        d = json.loads(urllib.request.urlopen(u, timeout=40).read())
    except Exception as e:
        return None, f"api:{type(e).__name__}"
    if not d.get("ok"):
        return None, d.get("error") or "not_ok"
    opts = d.get("options") or []
    return opts, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--drift", action="store_true",
                    help="chỉ xử lý goodsNo có trong reports/option_mismatch.csv")
    args = ap.parse_args()
    tok = token()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    prods = [{**{k: val(x) for k, x in d.get("fields", {}).items()},
              "_id": d["name"].rsplit("/", 1)[-1]} for d in fetch(tok, "products")]
    selling = [p for p in prods if p.get("status") != "archived" and p.get("isActive") is not False
               and p.get("isPublished") is True and p.get("isSellable") is not False
               and p.get("status") not in ("out_of_stock", "sold_out") and p.get("goodsNo")]
    if args.drift:
        import csv
        drift = set()
        with open(os.path.join(REPO, "reports", "option_mismatch.csv"), encoding="utf-8") as fh:
            for row in csv.DictReader(fh):
                if row.get("goodsNo"):
                    drift.add(row["goodsNo"])
        selling = [p for p in selling if p["goodsNo"] in drift]
    if args.limit:
        selling = selling[:args.limit]

    hidden = restored = skipped = errors = 0
    touched = []
    for p in selling:
        opts = p.get("options") or []
        if not opts:
            continue
        lo, err = live_options(p["goodsNo"])
        if err or not lo:
            errors += 1
            continue
        by_no = {str(o.get("o") or "").strip(): o for o in lo if o.get("o")}
        by_name = {norm(o.get("n")): o for o in lo if o.get("n")}
        changed = False
        new_opts = []
        for o in opts:
            o = dict(o)
            no = str(o.get("live_option_no") or "").strip()
            hit = by_no.get(no) if no else None
            if hit is None:
                hit = by_name.get(norm(o.get("name_kr") or o.get("name")))
            if hit is None:
                if o.get("isAvailable") is not False:
                    o.update({"isAvailable": False, "isSoldOut": True,
                              "unavailableReason": "oy_option_gone", "staleOptionAt": now})
                    hidden += 1
                    changed = True
                else:
                    skipped += 1
            else:
                if o.get("isAvailable") is False and o.get("unavailableReason") == "oy_option_gone":
                    o.pop("unavailableReason", None)
                    o.pop("staleOptionAt", None)
                    o["isAvailable"] = True
                    o["isSoldOut"] = bool(hit.get("s"))
                    restored += 1
                    changed = True
            new_opts.append(o)
        if changed:
            touched.append(p["_id"])
            if args.apply:
                patch(tok, p["_id"], {"options": new_opts})

    summary = {"at": now, "apply": args.apply, "selling": len(selling),
               "hidden": hidden, "restored": restored, "already_hidden": skipped,
               "api_errors": errors, "products_changed": len(touched)}
    with open(LOG, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(summary, ensure_ascii=False) + "\n")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
