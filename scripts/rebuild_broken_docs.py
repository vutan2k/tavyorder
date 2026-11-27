#!/usr/bin/env python3
"""Dựng lại đầy đủ 221 product doc bị PATCH ghi đè (Firestore REST PATCH = replace).

Nguồn: backup 202611270954 (doc cũ) + oy_new.json/trans (57 SKU mới) + audit_live (giá/tồn) + current options.

  python3 scripts/rebuild_broken_docs.py [--apply]
"""
import json
import os
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

BACKUP = "/Users/tan/tavy-korea-backups/firestore/202611270954/products.ndjson"
BROKEN = "/Users/tan/tavy-korea/reports/broken_ids.json"
CUR = "/Users/tan/tavy-korea/reports/current_broken_docs.json"
NEW = "/Users/tan/tavy-korea/reports/oy_new.json"
TRANS = "/Users/tan/tavy-korea/reports/oy_new_trans.json"
LIVE = "/Users/tan/tavy-korea/reports/audit_live.json"
RATES = "/Users/tan/tavy-korea/reports/audit_rates.json"
CAT_VI = {"skincare": "Chăm sóc da", "makeup": "Trang điểm", "mask": "Mặt nạ",
          "hair_body": "Body & Hair", "fragrance": "Nước hoa"}


def main():
    apply = "--apply" in sys.argv
    broken = json.load(open(BROKEN))
    cur = json.load(open(CUR))
    new = {x["goodsNo"]: x for x in json.load(open(NEW))}
    trans = json.load(open(TRANS))
    live = json.load(open(LIVE))
    rates = json.load(open(RATES))
    rate = float(rates["KRW"]["rate"])
    fee = float(rates.get("serviceFeePercent") or 20)
    vnd = lambda k: ing.calc_vnd(int(k), rate, fee)

    backup = {}
    for line in open(BACKUP):
        d = json.loads(line)
        backup[str(d.get("__id") or d.get("id"))] = d

    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    tok = ing.token() if apply else None
    docs = {}
    for gid in broken:
        b = dict(backup.get(gid) or {})
        c = cur.get(gid) or {}
        lv = live.get(gid) or {}
        tr = trans.get(gid) or {}
        nx = new.get(gid) or {}
        lvopts = {str(o.get("o")): o for o in (lv.get("options") or [])}

        name_vi = (tr.get("name_vi") or b.get("name_vi") or b.get("name")
                   or (nx.get("title_kr") if nx else "") or gid)
        brand = tr.get("brand_vi") or b.get("brand_vi") or b.get("brand") or nx.get("brand_kr", "")
        cat = tr.get("category") if tr.get("category") in CAT_VI else (b.get("category") if b.get("category") in CAT_VI else "skincare")
        sub = tr.get("subCategory") or b.get("subCategory") or "etc"

        opts = []
        for i, o in enumerate(c.get("options") or []):
            no = str(o.get("live_option_no") or o.get("no") or "")
            lo = lvopts.get(no) or {}
            krw = int(o.get("price_krw") or lo.get("p") or 0)
            sold = bool(o.get("isSoldOut") if "isSoldOut" in o else o.get("sold"))
            nm = o.get("name_vi") or o.get("name") or lo.get("n") or ""
            opts.append({
                "id": str(i + 1), "name": nm, "name_vi": nm,
                "name_kr": o.get("name_kr") or lo.get("n") or "",
                "price_krw": krw, "price_vnd": vnd(krw),
                "isSoldOut": sold, "is_sold_out": sold, "isAvailable": not sold,
                "imageUrl": o.get("imageUrl") or f"/products/{gid}.jpg",
                "origin_price_krw": int(o.get("origin_price_krw") or lo.get("op") or krw),
                "live_option_no": no, "match_type": "option_no",
                "synced_at": now, "live_missing": False,
            })

        avail_prices = [o["price_krw"] for o in opts if not o["isSoldOut"] and o["price_krw"] > 0]
        krw = min(avail_prices) if avail_prices else int(lv.get("salePrice") or b.get("foreignPrice") or nx.get("salePrice") or 0)
        orig = int(lv.get("originPrice") or b.get("originalPrice") or krw)
        avail = bool(avail_prices) if lv.get("ok") else bool(b.get("isAvailable", True))
        img = f"/products/{gid}.jpg" if os.path.exists(f"/Users/tan/tavy-korea/public/products/{gid}.jpg") else (b.get("productImage") or "")

        doc = {
            "id": gid, "goodsNo": gid, "firestoreId": gid,
            "name": name_vi, "name_vi": name_vi,
            "name_kr": b.get("name_kr") or nx.get("title_kr", ""),
            "nameKr": b.get("nameKr") or nx.get("title_kr", ""),
            "title": name_vi,
            "brand": brand, "brand_vi": brand,
            "brand_kr": b.get("brand_kr") or nx.get("brand_kr", ""),
            "brandKr": b.get("brandKr") or nx.get("brand_kr", ""),
            "category": cat, "category_vi": CAT_VI[cat], "subCategory": sub,
            "categoryPath": f"{CAT_VI[cat]} > {sub} > {sub}",
            "rank": b.get("rank", 0),
            "foreignPrice": krw, "price": krw, "salePrice": krw,
            "originPrice": orig, "originalPrice": orig, "originalPriceWon": orig,
            "priceVnd": vnd(krw), "originalPriceVnd": vnd(orig),
            "appliedKrwRate": rate, "appliedServiceFeePercent": fee,
            "discountRate": f"{round((1 - krw / orig) * 100)}%" if orig > krw > 0 else "0%",
            "productImage": img, "thumbnailUrl": img,
            "images": [img] if img else [],
            "optionsCount": len(opts), "hasOptions": bool(opts),
            "description": b.get("description") or f"{name_vi} - {brand} chính hãng, order tại Olive Young Hàn Quốc.",
            "usage": b.get("usage") or "Sử dụng theo hướng dẫn trên bao bì sản phẩm.",
            "status": "available" if avail else "out_of_stock",
            "isAvailable": avail, "isSoldOut": not avail, "is_sold_out": not avail,
            "isDiscontinued": False, "isPublished": True,
            "isHighEnd": False, "isChallenge": bool(b.get("isChallenge")),
            "origin": b.get("origin") or "KR", "storageProvider": "local",
            "productUrl": b.get("productUrl") or nx.get("url") or
                          f"https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo={gid}",
            "createdAt": b.get("createdAt") or now, "updatedAt": now,
            "lastAuditedAt": now, "reviewsCount": b.get("reviewsCount", 0),
            "optionsSyncedAt": now, "options": opts,
        }
        docs[gid] = doc

    json.dump(docs, open("/Users/tan/tavy-korea/reports/rebuilt_docs.json", "w"), ensure_ascii=False)
    print(f"{'APPLY' if apply else 'DRY'} dựng {len(docs)} doc")
    if not apply:
        k = next(iter(docs))
        d = docs[k]
        print(k, d["name"][:50], "|", d["status"], d["priceVnd"], "|", len(d["options"]), "opt")
        return

    ok = 0
    for gid, doc in docs.items():
        try:
            ing.patch_doc(tok, gid, doc)
            ok += 1
        except Exception as e:
            print("fail", gid, str(e)[:90])
    print(f"DONE ghi {ok}/{len(docs)}")


if __name__ == "__main__":
    main()
