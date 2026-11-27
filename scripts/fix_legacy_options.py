#!/usr/bin/env python3
"""Sửa 11 SKU legacy: option không có live_option_no -> dựng lại từ OY (dịch VI).
Đồng thời: archive SKU OY ngừng bán, khoá SKU OY hết toàn bộ phân loại.
"""
import json
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

LIVE = "/Users/tan/tavy-korea/reports/audit_live.json"
PRODS = "/Users/tan/tavy-korea/reports/audit_products.json"
RATES = "/Users/tan/tavy-korea/reports/audit_rates.json"


def main():
    apply = "--apply" in sys.argv
    live = json.load(open(LIVE))
    prods = {p["id"]: p for p in json.load(open(PRODS))}
    rates = json.load(open(RATES))
    rate = float(rates["KRW"]["rate"])
    fee = float(rates.get("serviceFeePercent") or 20)
    vnd = lambda k: ing.calc_vnd(int(k), rate, fee)
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    targets, arch, oos = [], [], []
    for gid, lv in live.items():
        p = prods.get(gid)
        if not p or p.get("isActive") is False:
            continue
        if not lv.get("ok"):
            if lv.get("discontinued"):
                arch.append(gid)
            continue
        lvopts = [o for o in (lv.get("options") or []) if int(o.get("p") or 0) > 0]
        if not lvopts:
            continue
        if not any(not o.get("s") for o in lvopts):
            oos.append(gid)
            continue
        if not any(str(o.get("live_option_no") or "") for o in (p.get("options") or [])):
            targets.append(gid)

    print("legacy cần dựng lại:", len(targets), targets)
    print("archive:", arch)
    print("hết hàng toàn bộ:", oos)

    names = []
    for gid in targets:
        names += [o.get("n") or "" for o in (live[gid].get("options") or []) if int(o.get("p") or 0) > 0]
    tr = {}
    uniq = sorted({n for n in names if n.strip()})
    for i in range(0, len(uniq), 25):
        chunk = uniq[i:i + 25]
        try:
            got = ing.translate_options(chunk)
            for idx, vi in got.items():
                if 0 <= idx < len(chunk):
                    tr[chunk[idx]] = vi
        except Exception as e:
            print("dịch lỗi", str(e)[:60])
        time.sleep(0.4)

    tok = ing.token() if apply else None
    done = 0
    for gid in targets:
        p = prods[gid]
        opts = []
        for i, lo in enumerate([o for o in live[gid]["options"] if int(o.get("p") or 0) > 0]):
            kr, sold = int(lo["p"]), bool(lo.get("s"))
            nm = tr.get(lo.get("n") or "") or (lo.get("n") or "")
            opts.append({
                "id": str(i + 1), "name": nm, "name_vi": nm, "name_kr": lo.get("n") or "",
                "price_krw": kr, "price_vnd": vnd(kr),
                "isSoldOut": sold, "is_sold_out": sold, "isAvailable": not sold,
                "imageUrl": p.get("productImage") or f"/products/{gid}.jpg",
                "origin_price_krw": int(lo.get("op") or kr),
                "live_option_no": str(lo.get("o") or ""), "match_type": "rebuilt_from_oy",
                "synced_at": now, "live_missing": False,
            })
        avail = [o["price_krw"] for o in opts if not o["isSoldOut"]]
        krw = min(avail) if avail else p.get("foreignPrice")
        upd = {"options": opts, "optionsCount": len(opts), "optionsSyncedAt": now, "updatedAt": now,
               "isAvailable": True, "status": "available", "isSoldOut": False, "is_sold_out": False}
        if krw:
            upd.update({"foreignPrice": krw, "price": krw, "salePrice": krw, "priceVnd": vnd(krw)})
        if apply:
            ing.patch_doc(tok, gid, upd)
        done += 1
        print("dựng", gid, len(opts), "opt")

    if apply:
        for gid in arch:
            ing.patch_doc(tok, gid, {"isActive": False, "isPublished": False, "status": "archived",
                                     "archiveReason": "discontinued_oy", "archivedAt": now,
                                     "isAvailable": False, "isSoldOut": True, "is_sold_out": True})
        for gid in oos:
            ing.patch_doc(tok, gid, {"isAvailable": False, "status": "out_of_stock",
                                     "isSoldOut": True, "is_sold_out": True, "updatedAt": now})
    print(f"{'DONE' if apply else 'DRY'} dựng {done} | archive {len(arch)} | khoá {len(oos)}")


if __name__ == "__main__":
    main()
