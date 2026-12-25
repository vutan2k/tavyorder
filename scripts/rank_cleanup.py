#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Chuẩn hoá rank: bỏ rank=0/âm/rác, bỏ rank của SKU không còn bán.

- Dry-run mặc định; --apply mới PATCH.
- Chỉ giữ rank nguyên dương 1..200 cho SKU đang bán.
- rank cũ lưu vào `rankPrev` để có thể khôi phục.
"""
import argparse
import datetime
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
REPO = "/Users/tan/tavy-korea"
LOG = os.path.join(REPO, "reports", "rank_cleanup.log")


def token():
    return subprocess.check_output(
        ["env", "-u", "PYTHONPATH", "python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True).strip()


def fetch(tok):
    out, page = [], None
    while True:
        u = f"{BASE}/products?pageSize=300" + (f"&pageToken={page}" if page else "")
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
    if k == "integerValue":
        return int(v)
    if k == "doubleValue":
        return float(v)
    if k == "nullValue":
        return None
    return v


def patch(tok, gid, fields):
    mask = "&".join(f"updateMask.fieldPaths={urllib.parse.quote(k)}" for k in fields)
    body = json.dumps({"fields": {k: ({"nullValue": None} if v is None else
                                     {"integerValue": str(v)} if isinstance(v, int) else
                                     {"stringValue": str(v)}) for k, v in fields.items()}}).encode()
    req = urllib.request.Request(f"{BASE}/products/{gid}?{mask}", data=body, method="PATCH",
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=60).read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    tok = token()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    docs = fetch(tok)
    fixes = []
    for d in docs:
        f = d.get("fields", {})
        gid = d["name"].rsplit("/", 1)[-1]
        rank = val(f.get("rank"))
        selling = (val(f.get("status")) != "archived" and val(f.get("isActive")) is not False
                   and val(f.get("isPublished")) is True and val(f.get("isSellable")) is not False
                   and val(f.get("status")) not in ("out_of_stock", "sold_out"))
        bad = rank is None
        keep = selling and isinstance(rank, (int, float)) and 1 <= rank <= 200
        if not bad and not keep:
            fixes.append((gid, rank, "invalid_or_not_selling", selling))
        elif keep and int(rank) != rank:
            fixes.append((gid, rank, "non_integer", selling))
    # chỉ xử lý khi cần
    if args.apply:
        for gid, rank, why, selling in fixes:
            patch(tok, gid, {"rankPrev": rank, "rank": None, "rankFixedAt": now})
    print(json.dumps({"at": now, "apply": args.apply, "docs": len(docs),
                      "fixes": len(fixes),
                      "by_reason": {r: sum(1 for x in fixes if x[2] == r) for r in {x[2] for x in fixes}}},
                     ensure_ascii=False))
    with open(LOG, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"at": now, "apply": args.apply, "fixes": len(fixes)}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    sys.exit(main())
