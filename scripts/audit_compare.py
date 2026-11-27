#!/usr/bin/env python3
"""So sánh catalog Firestore với dữ liệu OY cào tươi: giá từng phân loại, tồn kho, phân loại thiếu/thừa."""
import json


def main():
    prods = {p["id"]: p for p in json.load(open("/Users/tan/tavy-korea/reports/audit_products.json"))}
    live = json.load(open("/Users/tan/tavy-korea/reports/audit_live.json"))
    rates = json.load(open("/Users/tan/tavy-korea/reports/audit_rates.json"))
    rate = float(rates["KRW"]["rate"])
    fee = float(rates.get("serviceFeePercent") or 20)

    def vnd(krw):
        return int(round(krw * rate * (1 + fee / 100) / 1000) * 1000)

    rep = {"price_diff": [], "stock_diff": [], "missing_opt": [], "extra_opt": [], "prod_avail": [], "vnd_bad": [], "no_live": []}
    n_sku = n_opt = 0

    for gid, lv in live.items():
        p = prods.get(gid)
        if not p:
            continue
        if p.get("isActive") is False:
            continue
        n_sku += 1
        if not lv.get("ok"):
            rep["no_live"].append({"id": gid, "err": lv.get("error")})
            continue

        lvopts = {str(o.get("o")): o for o in (lv.get("options") or [])}
        webopts = {}
        for o in (p.get("options") or []):
            no = str(o.get("live_option_no") or o.get("no") or "")
            if no:
                webopts[no] = {
                    "no": no,
                    "name": o.get("name_vi") or o.get("name"),
                    "price_krw": o.get("price_krw"),
                    "price_vnd": o.get("price_vnd"),
                    "sold": bool(o.get("isSoldOut") or o.get("is_sold_out")),
                    "avail": o.get("isAvailable") is not False,
                }
        n_opt += len(lvopts)

        # giá & tồn kho từng phân loại
        for no, lo in lvopts.items():
            wo = webopts.get(no)
            if not wo:
                if lo.get("n") or lo.get("p"):
                    rep["missing_opt"].append({"id": gid, "no": no, "name": lo.get("n"), "krw": lo.get("p"), "sold": lo.get("s")})
                continue
            if int(wo.get("price_krw") or 0) != int(lo.get("p") or 0):
                rep["price_diff"].append({"id": gid, "no": no, "web": wo.get("price_krw"), "oy": lo.get("p")})
            if bool(wo.get("sold")) != bool(lo.get("s")):
                rep["stock_diff"].append({"id": gid, "no": no, "web_sold": bool(wo.get("sold")), "oy_sold": bool(lo.get("s"))})

        for no in webopts:
            if no and no not in lvopts:
                rep["extra_opt"].append({"id": gid, "no": no, "name": webopts[no].get("name")})

        # trạng thái bán
        live_avail = any(not o.get("s") for o in lvopts.values())
        web_avail = bool(p.get("isAvailable")) and p.get("status") == "available"
        if live_avail != web_avail:
            rep["prod_avail"].append({"id": gid, "web": web_avail, "oy": live_avail})

        # giá VND
        for o in (p.get("options") or []):
            if o.get("price_krw") and vnd(int(o["price_krw"])) != int(o.get("price_vnd") or 0):
                rep["vnd_bad"].append({"id": gid, "no": o.get("no"), "krw": o["price_krw"], "web_vnd": o.get("price_vnd"), "dung": vnd(int(o["price_krw"]))})
                break
        if p.get("foreignPrice") and vnd(int(p["foreignPrice"])) != int(p.get("priceVnd") or 0):
            rep["vnd_bad"].append({"id": gid, "no": "product", "krw": p["foreignPrice"], "web_vnd": p.get("priceVnd"), "dung": vnd(int(p["foreignPrice"]))})

    json.dump(rep, open("/Users/tan/tavy-korea/reports/audit_diff.json", "w"), ensure_ascii=False, indent=1)
    print(f"SKU so sánh {n_sku} | phân loại {n_opt}")
    for k, v in rep.items():
        print(f"{k}: {len(v)}")
    for k in ("price_diff", "stock_diff", "prod_avail", "missing_opt", "extra_opt", "vnd_bad", "no_live"):
        if rep[k]:
            print(f"\n--- {k} (mẫu 5) ---")
            for x in rep[k][:5]:
                print(" ", json.dumps(x, ensure_ascii=False)[:160])


if __name__ == "__main__":
    main()
