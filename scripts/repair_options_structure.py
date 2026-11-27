#!/usr/bin/env python3
"""Khôi phục cấu trúc option bị ghi đè (đổi key no->live_option_no, thêm lại field chuẩn)."""
import json
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing


def main():
    apply = "--apply" in sys.argv
    live = json.load(open("/Users/tan/tavy-korea/reports/audit_live.json"))
    prods = json.load(open("/Users/tan/tavy-korea/reports/audit_products.json"))
    tok = ing.token() if apply else None
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    fixed = 0

    for p in prods:
        if p.get("isActive") is False:
            continue
        opts = p.get("options") or []
        if not opts or not any("no" in o and "live_option_no" not in o for o in opts):
            continue
        lv = {str(o.get("o")): o for o in ((live.get(p["id"]) or {}).get("options") or [])}
        new = []
        for i, o in enumerate(opts):
            no = str(o.get("no") or o.get("live_option_no") or "")
            lo = lv.get(no) or {}
            new.append({
                "id": str(i + 1),
                "name": o.get("name") or o.get("name_vi") or "",
                "name_vi": o.get("name_vi") or o.get("name") or "",
                "name_kr": o.get("name_kr") or lo.get("n") or "",
                "price_krw": int(o.get("price_krw") or lo.get("p") or 0),
                "price_vnd": int(o.get("price_vnd") or 0),
                "isSoldOut": bool(o.get("sold")) if "sold" in o else bool(o.get("isSoldOut")),
                "is_sold_out": bool(o.get("sold")) if "sold" in o else bool(o.get("is_sold_out")),
                "imageUrl": o.get("imageUrl") or p.get("productImage") or "",
                "origin_price_krw": int(lo.get("op") or o.get("price_krw") or 0),
                "live_option_no": no,
                "match_type": "option_no",
                "synced_at": now,
                "live_missing": False,
                "isAvailable": (not bool(o.get("sold"))) if "sold" in o else (o.get("isAvailable") is not False),
            })
        fixed += 1
        if apply:
            ing.patch_doc(tok, p["id"], {"options": new, "optionsSyncedAt": now})
    print(f"{'DONE' if apply else 'DRY'} khôi phục {fixed} SKU")


if __name__ == "__main__":
    main()
