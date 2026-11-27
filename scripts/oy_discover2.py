#!/usr/bin/env python3
"""Dò SKU mới từ Best/Sale OY: 1 request/SKU, gap 5s, có resume.

  python3 scripts/oy_discover.py --out=reports/oy_new.json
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


def one(s, gid):
    for attempt in range(3):
        r = s.get(f.BASE + gid, timeout=20, headers=f.HDR)
        if r.status_code == 200:
            break
        if r.status_code == 429:
            print(f"  429 {gid}, nghỉ 60s (lần {attempt + 1})")
            time.sleep(60)
            continue
        return {"goodsNo": gid, "error": f"http_{r.status_code}"}
    else:
        return {"goodsNo": gid, "error": "429"}

    html = r.text
    sale, orig, sold_out, title = f.parse(html)
    if sale is None:
        return {"goodsNo": gid, "error": "no_price"}
    opts = f.extract_options(html)
    m = re.search(r'"(?:onlineBrandName|brandName|brandKoreanName)"\s*:\s*"([^"]{1,40})"', html)
    og = re.search(r'<meta property="og:image" content="([^"]+)"', html)
    return {
        "goodsNo": gid,
        "title_kr": title,
        "brand_kr": m.group(1) if m else "",
        "salePrice": sale,
        "originPrice": orig,
        "options": opts,
        "soldOut": sold_out,
        "ogImage": og.group(1) if og else "",
        "url": f.BASE + gid,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="reports/oy_new.json")
    ap.add_argument("--gap", type=float, default=5.0)
    args = ap.parse_args()

    cat = {x.get("goodsNo") for x in json.load(open("server/catalog-150.json")) if x.get("goodsNo")}
    s = requests.Session(impersonate="chrome124")
    s.get(f.WARMUP_URL, timeout=12, headers=f.HDR)

    cands = set()
    for u in SOURCES:
        r = s.get(u, timeout=20, headers=f.HDR)
        ids = set(re.findall(r"A0\d{11}", r.text))
        cands |= ids
        print(f"{u.rsplit('/', 1)[-1]}: {r.status_code} {len(ids)}")
        time.sleep(4)
    cands.discard("A000000000000")
    new = sorted(cands - cat)

    out = []
    if os.path.exists(args.out):
        out = [x for x in json.load(open(args.out)) if "error" not in x]
    done = {x["goodsNo"] for x in out}
    todo = [g for g in new if g not in done]
    print(f"ứng viên {len(cands)} | mới {len(new)} | còn phải cào {len(todo)}")

    for i, g in enumerate(todo, 1):
        try:
            d = one(s, g)
        except Exception as e:
            d = {"goodsNo": g, "error": str(e)[:80]}
        if "error" in d:
            print(f"[{i}/{len(todo)}] {g} SKIP {d['error']}")
        else:
            out.append(d)
            print(f"[{i}/{len(todo)}] {g} {d['salePrice']} opts={len(d['options'])}")
        json.dump(out, open(args.out, "w"), ensure_ascii=False, indent=1)
        time.sleep(args.gap)

    print(f"DONE {len(out)} SKU dùng được -> {args.out}")


if __name__ == "__main__":
    main()
