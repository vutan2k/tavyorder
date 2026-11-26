#!/usr/bin/env python3
"""Resolve high-end SKU -> mall product URL via Naver mobile search (no API).

Naver Shopping API closed 2026-07-31. Queries use the Korean name stored on the
SKU (nameKr); candidates are filtered to mall hosts, scored by Korean title
token overlap + perceptual-hash distance against the SKU image.

Writes /tmp/naver_map.json only; never touches Firestore.
"""
import argparse
import io
import json
import os
import re
import time
from urllib.parse import quote

from curl_cffi import requests as R
from PIL import Image

MALL_HOSTS = ("lotteon.com", "ssg.com", "thehyundai.com")
STOP_KR = {"세트", "기획", "단품", "본품", "리필", "증정", "한정", "선물", "추천"}
IMG_DIR = "/Users/tan/tavy-korea/public/products"


def dhash(img):
    img = img.convert("L").resize((9, 8), Image.LANCZOS)
    px = list(img.getdata())
    bits = 0
    for row in range(8):
        for col in range(8):
            bits = (bits << 1) | (1 if px[row * 9 + col] > px[row * 9 + col + 1] else 0)
    return bits


def ham(a, b):
    return bin(a ^ b).count("1")


def ktok(s):
    s = re.sub(r"[#\[\]()<>/+,]", " ", s or "")
    out = []
    for t in s.split():
        t = re.sub(r"[^0-9A-Za-z가-힣]", "", t)
        if len(t) < 2 or t in STOP_KR:
            continue
        if t not in out:
            out.append(t)
    return out


def cards(html):
    out, i, key = [], 0, '"slotType":"CARD","data":'
    while True:
        j = html.find(key, i)
        if j < 0:
            break
        s = html.rfind("{", 0, j)
        depth, k, ins, esc = 0, s, False, False
        while k < len(html):
            c = html[k]
            if ins:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    ins = False
            else:
                if c == '"':
                    ins = True
                elif c == "{":
                    depth += 1
                elif c == "}":
                    depth -= 1
                    if depth == 0:
                        break
            k += 1
        try:
            out.append(json.loads(html[s:k + 1])["data"])
        except Exception:
            pass
        i = k + 1
    return out


def search(query):
    url = "https://m.search.naver.com/search.naver?where=m&query=" + quote(query)
    for attempt in range(3):
        try:
            r = R.get(url, impersonate="chrome131", timeout=25)
            if r.status_code == 200:
                return cards(r.text)
        except Exception:
            pass
        time.sleep(2 + attempt * 3)
    return []


def clean(s):
    return re.sub(r"</?mark>", "", s or "").replace("&amp;", "&").strip()


def fetch_hash(url):
    try:
        r = R.get(url, impersonate="chrome131", timeout=20)
        if r.status_code != 200:
            return None
        return dhash(Image.open(io.BytesIO(r.content)))
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", default="/tmp/he_rows.json")
    ap.add_argument("--out", default="/tmp/naver_map.json")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--only", default="")
    args = ap.parse_args()

    rows = json.load(open(args.inp))
    if args.only:
        keep = {x.strip() for x in args.only.split(",")}
        rows = [r for r in rows if r["id"] in keep]
    if args.limit:
        rows = rows[: args.limit]

    result = {}
    for n, row in enumerate(rows, 1):
        sid = row["id"]
        ref_path = os.path.join(IMG_DIR, sid + ".jpg")
        ref = dhash(Image.open(ref_path)) if os.path.exists(ref_path) else None
        name_kr = row.get("nameKr") or ""
        toks = ktok(name_kr)
        brand_kr = (row.get("brandKr") or row["brand"]).strip()
        queries = [name_kr, f"{brand_kr} {name_kr}".strip()]
        if len(toks) > 3:
            queries.append(" ".join([brand_kr] + toks[:3]))
        if len(toks) > 2:
            queries.append(" ".join([brand_kr] + toks[:2]))

        cands, seen_url, used_q = [], set(), []
        for q in queries:
            if not q.strip() or q in used_q:
                continue
            used_q.append(q)
            for c in search(q):
                pc = (c.get("productUrl") or {}).get("pcUrl", "")
                if not any(h in pc for h in MALL_HOSTS):
                    continue
                url = pc.split("&utm_")[0]
                if url in seen_url:
                    continue
                seen_url.add(url)
                pn = clean(c.get("productName"))
                imgs = c.get("images") or []
                hit = sum(1 for t in toks if t in pn)
                cands.append({
                    "mall": clean(c.get("mallName")),
                    "name": pn,
                    "url": url,
                    "price": c.get("discountedSalePrice") or c.get("salePrice"),
                    "tok_hit": hit,
                    "tok_ratio": round(hit / len(toks), 3) if toks else 0,
                    "img": imgs[0].get("imageUrl") if imgs else None,
                    "query": q,
                })
            if cands:
                break
            time.sleep(1.2)

        for c in cands:
            c["dist"] = None
            if ref is not None and c["img"]:
                h = fetch_hash(c["img"])
                if h is not None:
                    c["dist"] = ham(ref, h)
        cands.sort(key=lambda x: (-x["tok_ratio"], x["dist"] if x["dist"] is not None else 99))
        for c in cands:
            c.pop("img", None)
        top = cands[0] if cands else None
        conf = "none"
        if top:
            d = top["dist"]
            ok_img = d is not None and d <= 8
            ok_tok = top["tok_ratio"] >= 0.6
            if ok_img and ok_tok:
                conf = "high"
            elif ok_img or ok_tok:
                conf = "low"
        result[sid] = {
            "brand": row["brand"], "name_kr": name_kr, "tokens": toks,
            "confidence": conf, "candidates": cands[:4],
        }
        t = top or {}
        print(f"[{n}/{len(rows)}] {sid} {conf:4} tok={t.get('tok_ratio','-')} d={t.get('dist','-')} {t.get('mall','-')} | {(t.get('name') or '')[:42]}")
        time.sleep(1.0)

    json.dump(result, open(args.out, "w"), ensure_ascii=False, indent=1)
    c = {}
    for v in result.values():
        c[v["confidence"]] = c.get(v["confidence"], 0) + 1
    print("summary", c, "->", args.out)


if __name__ == "__main__":
    main()
