#!/usr/bin/env python3
"""Đối soát & sửa catalog theo dữ liệu OY tươi (reports/audit_live.json).

- giá từng phân loại, tồn kho từng phân loại
- thêm phân loại OY mới (dịch VI), ẩn phân loại OY đã bỏ
- trạng thái bán của sản phẩm, giá VND theo tỷ giá hiện tại

  python3 scripts/apply_audit_fix.py            # dry-run
  python3 scripts/apply_audit_fix.py --apply
"""
import json
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

PRODS = "/Users/tan/tavy-korea/reports/audit_products.json"
LIVE = "/Users/tan/tavy-korea/reports/audit_live.json"
OUT = "/Users/tan/tavy-korea/reports/audit_fix_plan.json"


def norm(s):
    return "".join(ch for ch in str(s or "").lower() if ch.isalnum())


def main():
    apply = "--apply" in sys.argv
    prods = {p["id"]: p for p in json.load(open(PRODS))}
    live = json.load(open(LIVE))
    rates = json.load(open("/Users/tan/tavy-korea/reports/audit_rates.json"))
    rate = float(rates["KRW"]["rate"])
    fee = float(rates.get("serviceFeePercent") or 20)

    def vnd(krw):
        return ing.calc_vnd(int(krw), rate, fee)

    plan = []
    new_names = []
    for gid, lv in live.items():
        p = prods.get(gid)
        if not p or p.get("isActive") is False or not lv.get("ok"):
            continue
        lvopts = [o for o in (lv.get("options") or []) if int(o.get("p") or 0) > 0]
        if not lvopts:
            continue
        webopts = p.get("options") or []
        by_no = {str(o.get("no")): i for i, o in enumerate(webopts) if o.get("no")}
        by_name = {norm(o.get("name")): i for i, o in enumerate(webopts) if norm(o.get("name"))}

        used, adds, updates = set(), [], []
        for lo in lvopts:
            no = str(lo.get("o") or "")
            idx = by_no.get(no)
            if idx is None:
                idx = by_name.get(norm(lo.get("n")))
            if idx is None:
                adds.append(lo)
                new_names.append(lo.get("n") or "")
                continue
            used.add(idx)
            wo = webopts[idx]
            updates.append({
                "idx": idx,
                "krw": int(lo["p"]),
                "op": int(lo.get("op") or lo["p"]),
                "sold": bool(lo.get("s")),
                "no": no or wo.get("no") or "",
            })

        hides = [i for i in range(len(webopts)) if i not in used]
        live_avail = any(not o.get("s") for o in lvopts)
        plan.append({"id": gid, "updates": updates, "adds": adds, "hides": hides,
                     "live_avail": live_avail, "web_avail": bool(p.get("isAvailable")) and p.get("status") == "available"})

    # dịch tên phân loại mới
    tr = {}
    todo = sorted({n for n in new_names if n.strip()})
    for i in range(0, len(todo), 25):
        chunk = todo[i:i + 25]
        try:
            got = ing.translate_options(chunk)
            for idx, vi in got.items():
                if 0 <= idx < len(chunk):
                    tr[chunk[idx]] = vi
        except Exception as e:
            print("dịch fail", str(e)[:80])
        time.sleep(0.5)

    n_upd = sum(len(x["updates"]) for x in plan)
    n_add = sum(len(x["adds"]) for x in plan)
    n_hide = sum(len(x["hides"]) for x in plan)
    n_av = sum(1 for x in plan if x["live_avail"] != x["web_avail"])
    print(f"SKU {len(plan)} | cập nhật opt {n_upd} | thêm opt {n_add} | ẩn opt {n_hide} | đổi trạng thái bán {n_av}")
    print("mẫu dịch:", list(tr.items())[:3])
    json.dump({"plan": plan, "trans": {str(k): v for k, v in tr.items()}}, open(OUT, "w"), ensure_ascii=False, indent=1)

    if not apply:
        return

    tok = ing.token()
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    done = 0
    for item in plan:
        gid = item["id"]
        p = prods[gid]
        opts = [dict(o) for o in (p.get("options") or [])]
        for u in item["updates"]:
            o = opts[u["idx"]]
            o["price_krw"] = u["krw"]
            o["price_vnd"] = vnd(u["krw"])
            o["origin_price_krw"] = u["op"]
            o["isSoldOut"] = u["sold"]
            o["is_sold_out"] = u["sold"]
            o["isAvailable"] = not u["sold"]
            if u["no"]:
                o["live_option_no"] = u["no"]
            o["match_type"] = "option_no" if u["no"] else "name"
            o["synced_at"] = now
            o["live_missing"] = False
        for i in item["hides"]:
            opts[i]["isAvailable"] = False
            opts[i]["live_missing"] = True
        for lo in item["adds"]:
            name_kr = lo.get("n") or ""
            vi = tr.get(name_kr) or name_kr
            opts.append({
                "id": str(len(opts) + 1),
                "name": vi, "name_vi": vi, "name_kr": name_kr,
                "price_krw": int(lo["p"]), "price_vnd": vnd(int(lo["p"])),
                "origin_price_krw": int(lo.get("op") or lo["p"]),
                "isSoldOut": bool(lo.get("s")), "is_sold_out": bool(lo.get("s")),
                "isAvailable": not bool(lo.get("s")),
                "imageUrl": p.get("productImage") or "",
                "live_option_no": str(lo.get("o") or ""),
                "match_type": "added_from_oy", "synced_at": now,
                "live_missing": False,
            })

        live_prices = [o["price_krw"] for o in opts if o.get("isAvailable")]
        krw = min(live_prices) if live_prices else p.get("foreignPrice")
        upd = {
            "options": opts,
            "optionsCount": len(opts),
            "hasOptions": bool(opts),
            "isAvailable": item["live_avail"],
            "status": "available" if item["live_avail"] else "out_of_stock",
            "isSoldOut": not item["live_avail"],
            "is_sold_out": not item["live_avail"],
            "updatedAt": now,
            "optionsSyncedAt": now,
        }
        if krw:
            upd["foreignPrice"] = krw
            upd["salePrice"] = krw
            upd["price"] = krw
            upd["priceVnd"] = vnd(krw)
        try:
            ing.patch_doc(tok, gid, upd)
            done += 1
        except Exception as e:
            print("write fail", gid, str(e)[:100])
    print(f"DONE ghi {done}/{len(plan)} SKU")


if __name__ == "__main__":
    main()
