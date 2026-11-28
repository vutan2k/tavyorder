#!/usr/bin/env python3
"""Khôi phục SKU OY đang archived theo kết quả recheck.

- available    -> status available, isActive true, isSoldOut false
- out_of_stock -> status out_of_stock, isActive true, isSoldOut true
- discontinued -> giữ archived
- unknown      -> giữ archived
Ghi Firestore bằng PATCH có updateMask từng field.
"""
import json
import subprocess
import sys
import time
import urllib.parse
import urllib.request

REPO = "/Users/tan/tavy-korea"
PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
NOW = time.strftime("%Y-%m-%dT%H:%M:%S+09:00")


def token():
    return subprocess.check_output(["env", "-u", "PYTHONPATH", "python3",
                                    f"{REPO}/scripts/adc_token.py"], text=True).strip()


def patch(tok, gid, fields):
    q = urllib.parse.urlencode([("updateMask.fieldPaths", k) for k in fields])
    body = {"fields": {}}
    for k, v in fields.items():
        if isinstance(v, bool):
            body["fields"][k] = {"booleanValue": v}
        elif isinstance(v, int):
            body["fields"][k] = {"integerValue": str(v)}
        elif v is None:
            body["fields"][k] = {"nullValue": None}
        else:
            body["fields"][k] = {"stringValue": str(v)}
    req = urllib.request.Request(f"{BASE}/products/{gid}?{q}", data=json.dumps(body).encode(),
                                 method="PATCH",
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=60)


def main():
    apply = "--apply" in sys.argv
    live = json.load(open(f"{REPO}/reports/archived_live.json"))
    prods = {x["id"]: x for x in json.load(open(f"{REPO}/reports/archived_products.json"))}
    tok = token() if apply else None
    plan = []
    for gid, r in live.items():
        st = r.get("state")
        if st == "available":
            plan.append((gid, {"status": "available", "isActive": True, "isSoldOut": False,
                              "isSellable": True, "restoredAt": NOW}))
        elif st == "out_of_stock":
            plan.append((gid, {"status": "out_of_stock", "isActive": True, "isSoldOut": True,
                               "isSellable": False, "restoredAt": NOW}))
    print(f"{'APPLY' if apply else 'DRY'} | khôi phục {sum(1 for _,f in plan if f['status']=='available')} "
          f"| hết hàng {sum(1 for _,f in plan if f['status']=='out_of_stock')}")
    if not apply:
        return
    ok = 0
    for i, (gid, f) in enumerate(plan, 1):
        try:
            patch(tok, gid, f)
            ok += 1
        except Exception as e:
            print("FAIL", gid, str(e)[:80])
        if i % 40 == 0:
            print(f"{i}/{len(plan)} ok={ok}", flush=True)
    print("DONE", ok, "/", len(plan))


if __name__ == "__main__":
    main()
