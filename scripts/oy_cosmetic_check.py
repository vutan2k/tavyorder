#!/usr/bin/env python3
"""CLI nhỏ: in phân loại Olive Young của 1 goodsNo (dùng cho script Node).

    python3 oy_cosmetic_check.py A000000117457
    -> {"goodsNo": "...", "upper": "위생용품", "cosmetic": false}
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oy_cosmetics_filter import FORCE_DROP, FORCE_KEEP, KEEP_UPPER, _detail  # noqa: E402


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "goodsNo required"}))
        return 1
    g = sys.argv[1]
    if g in FORCE_KEEP:
        print(json.dumps({"goodsNo": g, "upper": "FORCE_KEEP", "cosmetic": True}, ensure_ascii=False))
        return 0
    if g in FORCE_DROP:
        print(json.dumps({"goodsNo": g, "upper": "FORCE_DROP", "cosmetic": False}, ensure_ascii=False))
        return 0
    try:
        d = _detail(g)
        up = ((d.get("standardCategory") or {}).get("upperCategoryName") or "")
    except Exception:
        up = ""
    cosmetic = (up in KEEP_UPPER) if up else None
    print(json.dumps({"goodsNo": g, "upper": up, "cosmetic": cosmetic}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
