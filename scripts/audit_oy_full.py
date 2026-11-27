#!/usr/bin/env python3
"""Audit toàn bộ SKU OY: cào tươi từng SKU (1 request, gap 4s, resume) -> reports/audit_live.json

  python3 scripts/audit_oy_full.py
"""
import json
import os
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import oy_price_fetch as f
from curl_cffi import requests

OUT = "/Users/tan/tavy-korea/reports/audit_live.json"


def main():
    man = json.load(open("/Users/tan/tavy-korea/server/catalog-150.json"))
    ids = [m["goodsNo"] for m in man if m.get("source") == "oy" and m.get("goodsNo")]
    ids = sorted(set(ids))

    res = {}
    if os.path.exists(OUT):
        res = json.load(open(OUT))
    todo = [g for g in ids if g not in res or not res[g].get("ok")]
    print(f"tổng {len(ids)} | đã có {len(res)} | cần cào {len(todo)}", flush=True)

    s = requests.Session(impersonate="chrome124")
    s.get(f.WARMUP_URL, timeout=15, headers=f.HDR)

    for i, g in enumerate(todo, 1):
        try:
            r = f.fetch(g, session=s, warmup=False)
        except Exception as e:
            r = {"ok": False, "error": str(e)[:80]}
        res[g] = r
        print(f"[{i}/{len(todo)}] {g} ok={r.get('ok')} {r.get('salePrice')} opts={len(r.get('options') or [])} {r.get('error') or ''}", flush=True)
        json.dump(res, open(OUT, "w"), ensure_ascii=False)
        time.sleep(4)

    ok = sum(1 for v in res.values() if v.get("ok"))
    print(f"DONE {ok}/{len(ids)} SKU đọc được -> {OUT}", flush=True)


if __name__ == "__main__":
    main()
