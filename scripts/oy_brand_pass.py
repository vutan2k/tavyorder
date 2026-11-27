#!/usr/bin/env python3
"""Lấy brand (onlineBrandName) cho từng SKU trong reports/oy_new.json — 1 request/SKU, resume."""
import json
import re
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import oy_price_fetch as f
from curl_cffi import requests

P = "/Users/tan/tavy-korea/reports/oy_new.json"


def main():
    data = json.load(open(P))
    todo = [x for x in data if not x.get("brand_kr")]
    print("cần lấy brand", len(todo))
    s = requests.Session(impersonate="chrome124")
    s.get(f.WARMUP_URL, timeout=12, headers=f.HDR)
    for i, x in enumerate(todo, 1):
        gid = x["goodsNo"]
        for attempt in range(3):
            r = s.get(f.BASE + gid, timeout=20, headers=f.HDR)
            if r.status_code == 200:
                break
            if r.status_code == 429:
                print("429 nghỉ 60s")
                time.sleep(60)
        if r.status_code != 200:
            print(f"[{i}/{len(todo)}] {gid} http_{r.status_code}")
            time.sleep(4)
            continue
        h = r.text.replace('\\"', '"')
        m = re.search(r'"onlineBrandName"\s*:\s*"([^"]{1,40})"', h)
        x["brand_kr"] = m.group(1) if m else ""
        print(f"[{i}/{len(todo)}] {gid} {x['brand_kr']}")
        json.dump(data, open(P, "w"), ensure_ascii=False, indent=1)
        time.sleep(4)
    print("DONE brand:", sum(1 for x in data if x.get("brand_kr")), "/", len(data))


if __name__ == "__main__":
    main()
