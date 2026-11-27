#!/usr/bin/env python3
"""Dịch nốt các tên phân loại còn tiếng Hàn (đang bán)."""
import json
import re
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

HAN = re.compile(r"[가-힣]")
PRODS = "/Users/tan/tavy-korea/reports/audit_products.json"


def main():
    apply = "--apply" in sys.argv
    prods = json.load(open(PRODS))
    todo, names = [], []
    for p in prods:
        if p.get("isActive") is False or p.get("status") != "available":
            continue
        idx = [i for i, o in enumerate(p.get("options") or [])
               if o.get("isAvailable") is not False and HAN.search(o.get("name_vi") or o.get("name") or "")]
        if idx:
            todo.append((p["id"], idx))
            names += [(p["options"][i].get("name_kr") or p["options"][i].get("name")) for i in idx]

    uniq = sorted({n for n in names if n.strip()})
    print("SKU", len(todo), "| option", len(names), "| tên riêng", len(uniq))
    tr = {}
    for i in range(0, len(uniq), 25):
        chunk = uniq[i:i + 25]
        try:
            got = ing.translate_options(chunk)
            for k, v in got.items():
                if 0 <= k < len(chunk):
                    tr[chunk[k]] = v
        except Exception as e:
            print("dịch lỗi", str(e)[:60])
        time.sleep(0.4)
    print("dịch được", len(tr), "/", len(uniq))

    tok = ing.token() if apply else None
    done = 0
    for gid, idxs in todo:
        p = next(x for x in prods if x["id"] == gid)
        opts = [dict(o) for o in p["options"]]
        changed = 0
        for i in idxs:
            o = opts[i]
            k = o.get("name_kr") or o.get("name")
            vi = tr.get(k)
            if vi:
                o["name"] = vi
                o["name_vi"] = vi
                changed += 1
        if changed and apply:
            ing.patch_doc(tok, gid, {"options": opts})
        done += 1
    print(f"{'DONE' if apply else 'DRY'} {done} SKU")


if __name__ == "__main__":
    main()
