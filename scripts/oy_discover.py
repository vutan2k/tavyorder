#!/usr/bin/env python3
"""Dò SKU mới từ trang Best/Sale của Olive Young và lấy dữ liệu cơ bản.

  python3 scripts/oy_discover.py --out=reports/oy_new.json

Chỉ đọc trang công khai, gap 2s giữa các SKU (tránh 429).
"""
import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oy_price_fetch as f
from curl_cffi import requests

SOURCES = [
    "https://www.oliveyoung.co.kr/store/main/getBestList.do",
    "https://www.oliveyoung.co.kr/store/main/getSaleList.do",
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="reports/oy_new.json")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    cat = {x.get("goodsNo") for x in json.load(open("server/catalog-150.json")) if x.get("goodsNo")}
    s = requests.Session(impersonate="chrome124")
    s.get(f.WARMUP_URL, timeout=12, headers=f.HDR)

    cands = set()
    for u in SOURCES:
        try:
            r = s.get(u, timeout=20, headers=f.HDR)
            ids = set(re.findall(r"A0\d{11}", r.text))
            cands |= ids
            print(f"{u.rsplit('/', 1)[-1]}: {r.status_code} {len(ids)} ids")
        except Exception as e:
            print("source fail", u, e)
        time.sleep(2)

    cands = {g for g in cands if g != "A000000000000"}
    new = sorted(cands - cat)
    if args.limit:
        new = new[: args.limit]
    print(f"ứng viên {len(cands)} | đã có {len(cands & cat)} | mới {len(new)}")

    out = []
    for i, g in enumerate(new, 1):
        r = f.fetch(g, session=s, warmup=False)
        if not r.get("ok"):
            print(f"[{i}/{len(new)}] {g} SKIP {r.get('error')}")
            time.sleep(2)
            continue
        html_brand = ""
        try:
            page = s.get(f.BASE + g, timeout=15, headers=f.HDR).text
            m = re.search(r'"onlineBrandName"\s*:\s*"([^"]{1,40})"', page)
            html_brand = m.group(1) if m else ""
            og = re.search(r'<meta property="og:image" content="([^"]+)"', page)
            img = og.group(1) if og else ""
            time.sleep(1.5)
        except Exception:
            img = ""
        opts = r.get("options") or []
        out.append({
            "goodsNo": g,
            "title_kr": r.get("title", ""),
            "brand_kr": html_brand,
            "salePrice": r.get("salePrice"),
            "originPrice": r.get("originPrice"),
            "options": opts,
            "soldOut": r.get("soldOut"),
            "ogImage": img,
            "url": r.get("url"),
        })
        print(f"[{i}/{len(new)}] {g} {r.get('salePrice')} KRW opts={len(opts)}")

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(out, open(args.out, "w"), ensure_ascii=False, indent=1)
    valid = [x for x in out if x["salePrice"] and x["options"]]
    print(f"DONE {len(out)} fetched, {len(valid)} dùng được -> {args.out}")


if __name__ == "__main__":
    main()
