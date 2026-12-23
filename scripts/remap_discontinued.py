#!/usr/bin/env python3
"""Tự động đổi link khi Olive Young xoay goodsNo (listing cũ 판매종료).

Luồng: quét product published không còn giá ok -> tìm listing mới trên OY
(DuckDuckGo site:) -> verify bằng API JSON của OY -> khớp thì relink.
Không khớp (OY 판매종료, không có hàng thay thế) thì TỰ NGỪNG BÁN
(status=out_of_stock, isSellable=false, isDiscontinued=true) và chỉ báo
Telegram 1 lần cho mỗi SKU — không chờ người duyệt.

Mặc định dry-run. --apply mới ghi Firestore.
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oy_cosmetics_filter import KEEP_UPPER as COSMETIC_UPPER  # noqa: E402

from curl_cffi import requests

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
REPO = "/Users/tan/tavy-korea"
QUEUE = os.path.join(REPO, "reports", "oy_remap_queue.json")
LOG = os.path.join(REPO, "reports", "oy_remap_log.jsonl")
POOL = os.path.join(REPO, "reports", "oy_pool.json")
CAT_CODES = ["10000010001", "10000010002", "10000010003", "10000010004", "10000010005", "10000010009"]
CAT_PAGES = 12
OY_PAGE = "https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo="
OY_API = "https://www.oliveyoung.co.kr/goods/api/v1/detail?goodsNo="
UA_HDR = {"Accept-Language": "ko-KR,ko;q=0.9",
          "Referer": "https://www.oliveyoung.co.kr/store/main/main.do"}


# ---------- firestore ----------
def token():
    return subprocess.check_output(
        ["env", "-u", "PYTHONPATH", "python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True).strip()


def fs_value(v):
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, float): return {"doubleValue": v}
    if v is None: return {"nullValue": None}
    if isinstance(v, list): return {"arrayValue": {"values": [fs_value(x) for x in v]}}
    if isinstance(v, dict): return {"mapValue": {"fields": {k: fs_value(x) for k, x in v.items()}}}
    return {"stringValue": str(v)}


def plain(v):
    if "stringValue" in v: return v["stringValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "doubleValue" in v: return v["doubleValue"]
    if "booleanValue" in v: return v["booleanValue"]
    if "nullValue" in v: return None
    if "arrayValue" in v: return [plain(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v: return {k: plain(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return v


def fs_get(tok, path, coll=None):
    u = BASE + path
    req = urllib.request.Request(u, headers={"Authorization": "Bearer " + tok})
    with urllib.request.urlopen(req, timeout=90) as r:
        d = json.load(r)
    return [{**{k: plain(v) for k, v in doc.get("fields", {}).items()},
             "_id": doc["name"].rsplit("/", 1)[-1]} for doc in d.get("documents", [])]


def fetch_all(tok, coll, page=300):
    out, tokp = [], None
    while True:
        q = f"?pageSize={page}" + (f"&pageToken={tokp}" if tokp else "")
        u = f"{BASE}/{coll}{q}"
        req = urllib.request.Request(u, headers={"Authorization": "Bearer " + tok})
        d = json.load(urllib.request.urlopen(req, timeout=90))
        out += d.get("documents", [])
        tokp = d.get("nextPageToken")
        if not tokp:
            break
    return out


def patch_doc(tok, gid, fields):
    mask = "&".join(f"updateMask.fieldPaths={urllib.parse.quote(k)}" for k in fields)
    body = json.dumps({"fields": {k: fs_value(v) for k, v in fields.items()}}).encode()
    req = urllib.request.Request(f"{BASE}/products/{gid}?{mask}", data=body, method="PATCH",
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=60).read()


# ---------- text matching ----------
def clean_kr(s):
    s = unicodedata.normalize("NFKC", s or "")
    s = re.sub(r"^(?:\[[^\]]{1,40}\]\s*)+", "", s)
    s = re.sub(r"\|\s*올리브영\s*$", "", s)
    return s.strip()


def toks(s):
    s = clean_kr(s).lower()
    s = re.sub(r"[^0-9a-z가-힣]+", " ", s)
    return {t for t in s.split() if len(t) >= 2}


def volumes(s):
    s = clean_kr(s).lower().replace(",", "")
    return set(re.findall(r"\d+(?:\.\d+)?\s*(?:ml|g|매|입|개|팩|정|호|매입|mlx\d)", s))


# ---------- olive young ----------
def refresh_pool(sess):
    """Cào danh sách ngành (getMCategoryList) làm pool dò link mới."""
    pool = {}
    for cat in CAT_CODES:
        for page in range(1, CAT_PAGES + 1):
            u = f"https://www.oliveyoung.co.kr/store/display/getMCategoryList.do?dispCatNo={cat}&pageIdx={page}"
            try:
                html = sess.get(u, timeout=30, headers=UA_HDR).text
            except Exception:
                break
            if "prd_info" not in html:
                break
            n0 = len(pool)
            for part in html.split('<div class="prd_info "')[1:]:
                m = re.search(r'data-ref-goodsNo="([A-Z0-9]{13})"', part)
                if not m:
                    continue
                g = m.group(1)
                name = re.search(r'class="tx_name">([^<]*)<', part)
                brand = re.search(r'class="tx_brand">([^<]*)<', part)
                price = re.search(r'class="tx_cur"><span class="tx_num">([\d,]+)<', part)
                pool.setdefault(g, {
                    "goodsNo": g,
                    "name": name.group(1).strip() if name else "",
                    "brand": brand.group(1).strip() if brand else "",
                    "price": int(price.group(1).replace(",", "")) if price else 0,
                    "cat": cat,
                })
            time.sleep(0.4)
            if len(pool) == n0:
                break
    if pool:
        json.dump({"at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "items": pool},
                  open(POOL, "w"), ensure_ascii=False)
    return pool


def load_pool(sess=None):
    try:
        d = json.load(open(POOL))
        age = (datetime.datetime.now(datetime.timezone.utc)
               - datetime.datetime.fromisoformat(d["at"])).days
        if age < 7:
            return d.get("items") or {}
    except Exception:
        pass
    return refresh_pool(sess) if sess else {}


def ddg_candidates(query, sess, limit=8):
    u = "https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(query)
    r = sess.get(u, timeout=25, headers=UA_HDR)
    ids = re.findall(r"A0\d{11}", r.text)
    out = []
    for g in ids:
        if g not in out:
            out.append(g)
    return out[:limit]


def oy_detail(goods_no, sess):
    try:
        r = sess.get(OY_API + goods_no, timeout=20, headers={"Accept": "application/json"})
        d = r.json().get("data")
        if not d:
            return None
        ti = d.get("thumbnailImage") or []
        img = ""
        if isinstance(ti, list) and ti:
            img = ti[0].get("url", "") + "/" + ti[0].get("path", "")
        opts = d.get("options") or []
        price = int(d.get("finalPrice") or d.get("salePrice") or 0)
        return {
            "goodsNo": goods_no,
            "title": d.get("goodsName") or "",
            "price": price,
            "soldOut": bool(d.get("soldOutFlag")),
            "saleable": bool(d.get("saleableFlag")),
            "displayable": bool(d.get("displayableFlag")),
            "displayEnd": d.get("displayEndDatetime") or "",
            "options": len(opts),
            "image": img,
            "brandNo": str(d.get("brand") or ""),
            "upCategory": ((d.get("standardCategory") or {}).get("upperCategoryName") or ""),
        }
    except Exception:
        return None


def score(base_title, base_brand, base_price, cand):
    bt = toks(base_title)
    ct = toks(cand["title"])
    if not bt or not ct:
        return 0.0, {}
    overlap = len(bt & ct) / len(bt)
    brand_hit = bool(toks(base_brand) & ct)
    ratio = (cand["price"] / base_price) if base_price else 0
    vol_hit = bool(volumes(base_title) & volumes(cand["title"]))
    s = 0.6 * overlap + 0.25 * (1 if brand_hit else 0) + 0.1 * (1 if 0.5 <= ratio <= 1.8 else 0) + 0.05 * (1 if vol_hit else 0)
    return round(s, 3), {"overlap": round(overlap, 3), "brand": brand_hit,
                         "ratio": round(ratio, 3), "vol": vol_hit}


# ---------- notify ----------
def telegram(text):
    try:
        env = {}
        for line in open(os.path.expanduser("~/.hermes/.env"), encoding="utf-8"):
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.strip().split("=", 1)
                env[k] = v.strip().strip('"').strip("'")
        tok = env.get("TELEGRAM_BOT_TOKEN")
        chat = env.get("TELEGRAM_HOME_CHANNEL") or "8575761420"
        if not tok:
            return
        data = urllib.parse.urlencode({"chat_id": chat, "text": text, "disable_web_page_preview": "true"}).encode()
        urllib.request.urlopen(f"https://api.telegram.org/bot{tok}/sendMessage", data=data, timeout=20)
    except Exception as e:
        print("telegram skip:", str(e)[:80])


# ---------- main ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    tok = token()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    cache = [{**{k: plain(v) for k, v in d.get("fields", {}).items()},
              "_id": d["name"].rsplit("/", 1)[-1]} for d in fetch_all(tok, "price_cache")]
    best = {}
    for c in cache:
        g = c.get("goodsNo")
        if not g:
            continue
        sc = (1 if c.get("ok") else 0, float(c.get("at") or 0) if not isinstance(c.get("at"), str) else 0)
        if g not in best or sc > best[g][0]:
            best[g] = (sc, c)

    prods = [{**{k: plain(v) for k, v in d.get("fields", {}).items()},
              "_id": d["name"].rsplit("/", 1)[-1]} for d in fetch_all(tok, "products")]
    owner = {}
    for p in prods:
        for g in [p.get("goodsNo")] + [o.get("goodsNo") for o in (p.get("offers") or [])]:
            if g:
                owner.setdefault(g, []).append(p["_id"])

    dead = []
    for p in prods:
        if p.get("isPublished") is not True or p.get("status") == "archived" or p.get("isSellable") is False:
            continue
        gids = [p.get("goodsNo")] + [o.get("goodsNo") for o in (p.get("offers") or [])]
        gids = [g for g in dict.fromkeys(gids) if g]
        if any(g in best and best[g][1].get("ok") for g in gids):
            continue
        if not any(g in best and best[g][1].get("error") == "discontinued" for g in gids):
            continue
        dead.append((p, gids))

    if args.limit:
        dead = dead[:args.limit]
    print(f"dead listings: {len(dead)}")

    sess = requests.Session(impersonate="chrome124")
    sess.get("https://www.oliveyoung.co.kr/store/main/main.do", timeout=15, headers=UA_HDR)

    relinked, queued = [], []
    for p, gids in dead:
        base_brand = p.get("brand_kr") or p.get("brand") or ""
        base_title = p.get("name_kr") or p.get("name_vi") or ""
        base_price = int(p.get("foreignPrice") or p.get("salePrice") or 0)
        q = f"site:oliveyoung.co.kr {clean_kr(base_title)[:70]}"
        cands = []
        cand_ids = []
        pool = load_pool(sess)
        if pool:
            bt, bb = toks(base_title), toks(base_brand)
            ranked = []
            for g, it in pool.items():
                if g in gids:
                    continue
                ct = toks(it.get("name") or "")
                if not ct:
                    continue
                ov = len(bt & ct) / max(1, len(bt))
                if ov >= 0.45 and (bb & ct or bb & toks(it.get("brand") or "")):
                    ranked.append((ov, g))
            ranked.sort(reverse=True)
            cand_ids = [g for _, g in ranked[:8]]
        if not cand_ids:
            time.sleep(2.5)
            core = " ".join(list(toks(base_title))[:5])
            cand_ids = ddg_candidates(q, sess) or ddg_candidates(
                f"site:oliveyoung.co.kr {base_brand} {core}", sess)
        for g in cand_ids:
            if g in gids:
                continue
            d = oy_detail(g, sess)
            time.sleep(1.2)
            if not d or not d["saleable"] or not d["displayable"] or d["soldOut"] or d["price"] <= 0:
                continue
            # chỉ nhận listing là mỹ phẩm (tránh relink sang hàng không bán)
            if d.get("upCategory") and d["upCategory"] not in COSMETIC_UPPER:
                continue
            if d["displayEnd"] and d["displayEnd"] < now[:10]:
                continue
            sc, why = score(base_title, base_brand, base_price, d)
            d.update({"score": sc, "why": why})
            cands.append(d)
            if len(cands) >= 4:
                break
        cands.sort(key=lambda x: x["score"], reverse=True)
        top = cands[0] if cands else None

        if top and top["score"] >= 0.8 and top["why"].get("brand") and not (owner.get(top["goodsNo"], []) and p["_id"] not in owner.get(top["goodsNo"], [])):
            fields = {
                "goodsNo": top["goodsNo"],
                "productUrl": OY_PAGE + top["goodsNo"],
                "status": "available", "isSellable": True, "isSoldOut": False,
                "isDiscontinued": False, "isActive": True, "isPublished": True,
                "name_kr": top["title"],
                "offers": [{"goodsNo": top["goodsNo"], "title": top["title"][:200],
                            "priceKrw": top["price"], "priority": 1, "source": "oy",
                            "inStock": True, "verified": "auto-remap",
                            "addedAt": now, "lastSeen": now}],
                "remapHistory": (p.get("remapHistory") or []) + [{
                    "from": p.get("goodsNo"), "to": top["goodsNo"], "at": now,
                    "score": top["score"], "why": top["why"]}],
            }
            if top["image"]:
                fields.update({"thumbnailUrl": top["image"], "productImage": top["image"],
                               "images": [top["image"]]})
            print(f"RELINK {p['_id']} {p.get('goodsNo')} -> {top['goodsNo']} score={top['score']} :: {top['title'][:50]}")
            if args.apply:
                patch_doc(tok, p["_id"], fields)
            relinked.append({"id": p["_id"], "to": top["goodsNo"], "score": top["score"]})
        else:
            queued.append({"id": p["_id"], "name": base_title[:70], "goodsNo": p.get("goodsNo"),
                           "candidates": [{"goodsNo": c["goodsNo"], "title": c["title"][:80],
                                           "price": c["price"], "score": c["score"],
                                           "why": c["why"]} for c in cands[:3]]})
            print(f"PAUSE {p['_id']} {p.get('goodsNo')} cands={len(cands)} top={top['score'] if top else 0}")
            if args.apply:
                # OY đã 판매종료 và không có listing thay thế đủ tin cậy -> tự ngừng bán,
                # giữ trang để khách thấy "hết hàng" thay vì link chết.
                patch_doc(tok, p["_id"], {
                    "status": "out_of_stock", "isSoldOut": True, "isSellable": False,
                    "isDiscontinued": True,
                    "sellableReason": "oy_discontinued_no_replacement",
                    "sellPausedAt": now,
                    "remapHistory": (p.get("remapHistory") or []) + [{
                        "from": p.get("goodsNo"), "to": None, "at": now,
                        "action": "paused", "reason": "oy_discontinued_no_replacement",
                    }],
                })

    if args.apply:
        try:
            prev_ids = {q.get("id") for q in json.load(open(QUEUE, encoding="utf-8"))}
        except Exception:
            prev_ids = set()
        json.dump(queued, open(QUEUE, "w"), ensure_ascii=False, indent=1)
        with open(LOG, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"at": now, "relinked": relinked, "paused": len(queued)}, ensure_ascii=False) + "\n")
        new_paused = [q for q in queued if q["id"] not in prev_ids]
        if relinked or new_paused:
            lines = []
            if relinked:
                lines.append(f"OY remap: {len(relinked)} đổi link")
                for r in relinked[:5]:
                    lines.append(f"- {r['id']} → {r['to']}")
            if new_paused:
                lines.append(f"Ngừng bán {len(new_paused)} SKU (OY 판매종료, không có hàng thay thế):")
                for q in new_paused[:6]:
                    lines.append(f"- {q['id']} {q['name']}")
            telegram("\n".join(lines))
    print(f"relinked={len(relinked)} queued={len(queued)}")


if __name__ == "__main__":
    main()
