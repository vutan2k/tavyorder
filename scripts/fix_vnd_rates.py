#!/usr/bin/env python3
"""Chuẩn hoá VND theo tỷ giá hiện tại + ẩn SKU OY đã ngừng bán."""
import json
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

PRODS = "/Users/tan/tavy-korea/reports/audit_products.json"
LIVE = "/Users/tan/tavy-korea/reports/audit_live.json"


def main():
    apply = "--apply" in sys.argv
    prods = json.load(open(PRODS))
    live = json.load(open(LIVE))
    rates = json.load(open("/Users/tan/tavy-korea/reports/audit_rates.json"))
    rate = float(rates["KRW"]["rate"])
    fee = float(rates.get("serviceFeePercent") or 20)
    vnd = lambda krw: ing.calc_vnd(int(krw), rate, fee)

    tok = ing.token() if apply else None
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    n_fix = n_arch = 0
    for p in prods:
        if p.get("isActive") is False:
            continue
        gid = p["id"]
        lv = live.get(gid) or {}
        if lv and not lv.get("ok") and lv.get("discontinued"):
            if apply:
                ing.patch_doc(tok, gid, {
                    "isActive": False, "isPublished": False, "status": "archived",
                    "archiveReason": "discontinued_oy", "archivedAt": now,
                    "isAvailable": False, "isSoldOut": True, "is_sold_out": True,
                })
            n_arch += 1
            print("archive", gid, p.get("name", "")[:40])
            continue

        upd = {}
        opts = []
        dirty = False
        for o in (p.get("options") or []):
            krw = int(o.get("price_krw") or 0)
            if krw and vnd(krw) != int(o.get("price_vnd") or 0):
                o = dict(o)
                o["price_vnd"] = vnd(krw)
                dirty = True
            opts.append(o)
        if dirty:
            upd["options"] = opts
        if p.get("foreignPrice") and vnd(p["foreignPrice"]) != int(p.get("priceVnd") or 0):
            upd["priceVnd"] = vnd(p["foreignPrice"])
        if upd:
            n_fix += 1
            if apply:
                ing.patch_doc(tok, gid, upd)
    print(f"{'DONE' if apply else 'DRY'} sửa VND {n_fix} SKU | archive {n_arch}")


if __name__ == "__main__":
    main()
