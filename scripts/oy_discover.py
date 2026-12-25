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
from oy_cosmetics_filter import KEEP_UPPER

SOURCES = [
    "https://www.oliveyoung.co.kr/store/main/getBestList.do",
    "https://www.oliveyoung.co.kr/store/main/getSaleList.do",
]


def detail_meta(session, goods_no):
    """1 request JSON: brand + ngành chuẩn OY. Lỗi → ('', '')."""
    try:
        r = session.get(
            f"https://www.oliveyoung.co.kr/goods/api/v1/detail?goodsNo={goods_no}",
            timeout=15,
            headers={"Accept": "application/json", "Referer": f.BASE + goods_no},
        )
        data = (r.json() or {}).get("data") or {}
        up = ((data.get("standardCategory") or {}).get("upperCategoryName") or "").strip()
        return (data.get("onlineBrandName") or "").strip(), up
    except Exception:
        return "", ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="reports/oy_new.json")
    ap.add_argument("--limit", type=int, default=0, help="số ứng viên tối đa sẽ thử")
    ap.add_argument("--want", type=int, default=12, help="số SKU hợp lệ cần lấy")
    ap.add_argument("--max-seconds", type=int, default=240, help="dừng sớm nếu quá thời gian")
    args = ap.parse_args()
    t0 = time.time()

    cat = {x.get("goodsNo") for x in json.load(open("server/catalog-150.json")) if x.get("goodsNo")}
    s = requests.Session(impersonate="chrome124")
    s.get(f.WARMUP_URL, timeout=12, headers=f.HDR)

    ordered = []
    for u in SOURCES:
        try:
            r = s.get(u, timeout=20, headers=f.HDR)
            ids = re.findall(r"A0\d{11}", r.text)
            ordered += ids
            print(f"{u.rsplit('/', 1)[-1]}: {r.status_code} {len(set(ids))} ids")
        except Exception as e:
            print("source fail", u, e)
        time.sleep(2)

    seen = set()
    new = []
    for g in ordered:
        if g in seen or g in cat:
            continue
        seen.add(g)
        new.append(g)
    if args.limit:
        new = new[: args.limit]
    print(f"ứng viên mới {len(new)} (đã có {len(set(ordered) & cat)})")

    out = []
    attempts = 0
    for g in new:
        if len(out) >= args.want:
            break
        if time.time() - t0 > args.max_seconds:
            print(f"hết {args.max_seconds}s, dừng với {len(out)} SKU")
            break
        attempts += 1
        r = {}
        for attempt in range(2):
            r = f.fetch(g, session=s, warmup=False)
            if r.get("ok"):
                break
            if r.get("error") == "discontinued":
                break
            print(f"  retry {attempt + 1} {g[-4:]} {r.get('error')}")
            time.sleep(2 + attempt * 3)
        if not r.get("ok"):
            # 429/soft-block: session đã bị đánh dấu → đổi session mới rồi thử lại 1 lần
            if r.get("status") == 429:
                try:
                    s = requests.Session(impersonate="chrome124")
                    s.get(f.WARMUP_URL, timeout=12, headers=f.HDR)
                    time.sleep(10)
                    r = f.fetch(g, session=s, warmup=False)
                except Exception:
                    pass
        if not r.get("ok"):
            print(f"[{attempts}] {g[-4:]} SKIP {r.get('error') or r.get('status')}")
            time.sleep(2)
            continue
        html_brand, upper = detail_meta(s, g)
        time.sleep(0.8)
        if upper and upper not in KEEP_UPPER:
            print(f"[{attempts}] {g[-4:]} bỏ ngành {upper}")
            continue
        img = r.get("imageUrl") or ""
        opts = r.get("options") or []
        if not r.get("salePrice") or not opts:
            print(f"[{attempts}] {g[-4:]} thiếu giá/option")
            continue
        out.append({
            "goodsNo": g,
            "title_kr": r.get("title", ""),
            "brand_kr": html_brand,
            "upper": upper,
            "salePrice": r.get("salePrice"),
            "originPrice": r.get("originPrice"),
            "options": opts,
            "soldOut": r.get("soldOut"),
            "ogImage": img,
            "url": r.get("url"),
            "oyRank": len(out) + 1,
        })
        print(f"[{attempts}] {g[-4:]} {r.get('salePrice')} KRW opts={len(opts)}")

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(out, open(args.out, "w"), ensure_ascii=False, indent=1)
    print(f"DONE {len(out)} dùng được / {attempts} đã thử -> {args.out}")


if __name__ == "__main__":
    main()
