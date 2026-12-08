#!/usr/bin/env python3
"""Job dọn: xoá mọi sản phẩm không phải mỹ phẩm khỏi Firestore.

Chạy định kỳ (launchd com.tavy.oycosmeticguard). Mặc định dry-run.
  --apply   xoá thật + cập nhật manifest/static catalog
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oy_cosmetics_filter import KEEP_UPPER, is_cosmetic  # noqa: E402

REPO = "/Users/tan/tavy-korea"
PROJ = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJ}/databases/(default)/documents"
APPLY = "--apply" in sys.argv
LOG = os.path.join(REPO, "reports", "oy_cosmetic_guard.jsonl")


def token():
    return subprocess.run(["python3", os.path.join(REPO, "scripts", "adc_token.py")],
                          capture_output=True, text=True).stdout.strip()


def query(tok, coll, limit=1000):
    u = f"{BASE}:runQuery"
    q = {"structuredQuery": {"from": [{"collectionId": coll}], "limit": limit}}
    req = urllib.request.Request(u, data=json.dumps(q).encode(),
                                 headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    return [r["document"] for r in json.load(urllib.request.urlopen(req)) if r.get("document")]


def patch(tok, pid, fields):
    mask = "&".join(f"updateMask.fieldPaths={k}" for k in fields)
    req = urllib.request.Request(f"{BASE}/products/{pid}?{mask}",
                                 data=json.dumps({"fields": fields}).encode(), method="PATCH",
                                 headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    urllib.request.urlopen(req)


def delete(tok, pid):
    req = urllib.request.Request(f"{BASE}/products/{pid}", method="DELETE",
                                 headers={"Authorization": f"Bearer {tok}"})
    urllib.request.urlopen(req)


def new_sess():
    from curl_cffi import requests
    s = requests.Session(impersonate="chrome124")
    s.get("https://www.oliveyoung.co.kr/store/main/main.do", timeout=15)
    return s


def main():
    tok = token()
    docs = query(tok, "products")
    live = []
    for d in docs:
        f = d["fields"]
        g = lambda k: f.get(k, {}).get("stringValue")
        b = lambda k: f.get(k, {}).get("booleanValue")
        if g("status") == "archived" or b("isActive") is False or not b("isPublished"):
            continue
        live.append({"pid": d["name"].split("/")[-1], "goodsNo": g("goodsNo") or d["name"].split("/")[-1],
                     "cached": g("oyUpperCategory")})

    need = [p for p in live if not p["cached"]]
    print(f"[guard] live={len(live)} cần kiểm tra={len(need)} apply={APPLY}", flush=True)

    sess = new_sess()
    dropped, tagged, failed = [], 0, []
    for i, p in enumerate(need, 1):
        try:
            ok, up = is_cosmetic(p["goodsNo"], sess)
        except Exception:
            failed.append(p["pid"])
            ok, up = None, ""
        if ok is None or not up:
            failed.append(p["pid"])
            print(f"[guard] SKIP (không lấy được phân loại) {p['pid']}", flush=True)
        elif not ok:
            dropped.append({**p, "up": up})
            print(f"[guard] DROP {p['pid']} {up}", flush=True)
        else:
            tagged += 1
            if APPLY:
                patch(tok, p["pid"], {"oyUpperCategory": {"stringValue": up},
                                      "oyUpperCheckedAt": {"stringValue": datetime.now(timezone.utc).isoformat()}})
        if i % 25 == 0:
            sess = new_sess()
            print(f"[guard] ...{i}/{len(need)} drop={len(dropped)} fail={len(failed)}", flush=True)
        time.sleep(1.05)

    if dropped and APPLY:
        # xác minh lần 2 trước khi xoá (tránh đọc nhầm 1 lần)
        confirmed = []
        for p in dropped:
            try:
                ok2, up2 = is_cosmetic(p["goodsNo"], sess)
            except Exception:
                continue
            if ok2 is False and up2:
                confirmed.append({**p, "up": up2})
            time.sleep(1.05)
        dropped = confirmed
        for p in dropped:
            try:
                delete(tok, p["pid"])
            except Exception as e:
                print("[guard] del err", p["pid"], str(e)[:60], flush=True)
        # bỏ khỏi manifest + static catalog để price-api thôi cào
        goods = {p["goodsNo"] for p in dropped}
        ids = {p["pid"] for p in dropped}
        for path in (os.path.join(REPO, "server/catalog-150.json"),
                     os.path.join(REPO, "public/data/all_products_catalog.json"),
                     os.path.join(REPO, "public/data/playwright_scraped_products.json")):
            if not os.path.exists(path):
                continue
            arr = json.load(open(path))
            arr = [e for e in arr if not (isinstance(e, dict) and (e.get("id") in ids or e.get("goodsNo") in goods))]
            json.dump(arr, open(path, "w"), ensure_ascii=False, separators=(",", ":"))

    rec = {"at": datetime.now(timezone.utc).isoformat(), "live": len(live), "checked": len(need),
           "dropped": [p["pid"] for p in dropped], "tagged": tagged, "failed": failed, "apply": APPLY}
    with open(LOG, "a") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(f"[guard] xong: drop={len(dropped)} tag={tagged} fail={len(failed)}", flush=True)


if __name__ == "__main__":
    main()
