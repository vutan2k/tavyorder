#!/usr/bin/env python3
"""Bổ sung bản dịch còn thiếu + làm sạch tag marketing trong tên phân loại."""
import json
import re
import sys
import time

sys.path.insert(0, "/Users/tan/tavy-korea/scripts")
import ingest_new_oy as ing

D = "/Users/tan/tavy-korea/reports/oy_new.json"
T = "/Users/tan/tavy-korea/reports/oy_new_trans.json"
O = "/Users/tan/tavy-korea/reports/oy_new_opt_trans.json"
TAG = re.compile(r"^\s*(\[[^\]]{1,30}\]\s*)+")


def main():
    data = json.load(open(D))
    trans = json.load(open(T))
    ocache = json.load(open(O))

    for x in data:
        gid = x["goodsNo"]
        if gid not in trans:
            try:
                got = ing.translate_products([x])
                if gid in got:
                    trans[gid] = got[gid]
                    print("bổ sung tên", gid, got[gid].get("name_vi"))
            except Exception as e:
                print("fail tên", gid, str(e)[:80])
            json.dump(trans, open(T, "w"), ensure_ascii=False, indent=1)
            time.sleep(1)

        names = [o["n"] for o in x["options"]]
        need = [i for i, n in enumerate(names) if i not in (ocache.get(gid) or {})]
        if need:
            got = {}
            for i in need:
                try:
                    r = ing.translate_options([names[i]])
                    if 0 in r:
                        got[i] = r[0]
                except Exception:
                    pass
                time.sleep(0.3)
            if got:
                ocache.setdefault(gid, {}).update(got)
                json.dump(ocache, open(O, "w"), ensure_ascii=False, indent=1)
                print("bổ sung opt", gid, len(got), "/", len(need))

    # làm sạch tag
    clean = 0
    for gid, m in ocache.items():
        for k, v in list(m.items()):
            nv = TAG.sub("", v).strip()
            if nv != v:
                m[k] = nv
                clean += 1
    json.dump(ocache, open(O, "w"), ensure_ascii=False, indent=1)
    print("DONE: trans", len(trans), "| opt sku", len(ocache), "| làm sạch", clean)


if __name__ == "__main__":
    main()
