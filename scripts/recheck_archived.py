#!/usr/bin/env python3
"""Quét lại SKU đang archived trên OY, phân loại khôi phục / hết hàng / ngừng bán.

1 request/SKU, session ấm dùng lại, gap 4.5s, resume từ reports/archived_live.json.
Output: reports/archived_live.json  {id: {state, opts, live, in_stock, price}}
state: available | out_of_stock | discontinued | unknown
"""
import json
import os
import re
import sys
import time

from curl_cffi import requests

REPO = "/Users/tan/tavy-korea"
OUT = f"{REPO}/reports/archived_live.json"
SRC = f"{REPO}/reports/archived_products.json"
BASE = "https://www.oliveyoung.co.kr"
GAP = 4.5


def load():
    if os.path.exists(OUT):
        return json.load(open(OUT))
    return {}


def options_of(html):
    u = html.replace('\\"', '"').replace('\\\\', '\\')
    i = u.find('"options":[')
    if i < 0:
        return []
    s = u.find('[', i)
    depth = 0
    for j in range(s, len(u)):
        if u[j] == '[':
            depth += 1
        elif u[j] == ']':
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(u[s:j + 1])
                except Exception:
                    return []
    return []


def fetch(sess, gid):
    r = sess.get(f"{BASE}/store/goods/getGoodsDetail.do?goodsNo={gid}", timeout=25)
    if r.status_code == 404:
        return {"state": "discontinued", "http": 404}
    if r.status_code != 200:
        return {"state": "unknown", "http": r.status_code}
    h = r.text
    if "판매종료" in h or "판매중지" in h:
        return {"state": "discontinued", "http": 200}
    if "잠시만 기다려" in h or "RAY_ID" in h:
        return {"state": "unknown", "http": 200, "blocked": True}
    opts = options_of(h)
    sale = [o for o in opts if not o.get("soldOutFlag")]
    prices = [int(o.get("finalPrice") or 0) for o in sale if int(o.get("finalPrice") or 0) > 0]
    if not opts:
        return {"state": "unknown", "http": 200, "opts": 0}
    return {
        "state": "available" if sale else "out_of_stock",
        "http": 200,
        "opts": len(opts),
        "live": len(sale),
        "price": min(prices) if prices else None,
    }


def main():
    items = [x for x in json.load(open(SRC)) if x["id"].startswith("A0")]
    done = load()
    todo = [x for x in items if x["id"] not in done]
    print(f"tổng {len(items)} | đã có {len(done)} | cần {len(todo)}", flush=True)
    if not todo:
        return
    s = requests.Session(impersonate="chrome124")
    print("warm", s.get(f"{BASE}/store/main/main.do", timeout=20).status_code, flush=True)
    time.sleep(2)
    consec = 0
    for n, it in enumerate(todo, 1):
        gid = it["id"]
        try:
            res = fetch(s, gid)
        except Exception as e:
            res = {"state": "unknown", "err": str(e)[:60]}
        if res.get("blocked") or res.get("http") == 429:
            consec += 1
            print(f"[{n}] BLOCK {gid} -> nghỉ 90s", flush=True)
            time.sleep(90)
            s = requests.Session(impersonate="chrome124")
            s.get(f"{BASE}/store/main/main.do", timeout=20)
            continue
        consec = 0
        done[gid] = res
        json.dump(done, open(OUT, "w"), ensure_ascii=False)
        if n % 20 == 0 or n == len(todo):
            from collections import Counter
            c = Counter(v["state"] for v in done.values())
            print(f"[{n}/{len(todo)}] {dict(c)}", flush=True)
        time.sleep(GAP)
    from collections import Counter
    print("DONE", dict(Counter(v["state"] for v in done.values())))


if __name__ == "__main__":
    main()
