"""Bộ lọc: chỉ cho phép mỹ phẩm từ Olive Young vào web.

Dùng chung cho các job cào/nhập liệu. Olive Young trả phân loại chuẩn trong
`standardCategory.upperCategoryName` của API detail.
"""
import json
import time

KEEP_UPPER = {
    "기초화장품",     # skincare
    "색조화장품",     # makeup
    "헤어용품",       # hair care
    "바디용품",       # body care
    "프래그런스",     # fragrance
    "미용소품",       # beauty tools (cọ, mi giả, búi tóc...)
}

# Sản phẩm OY xếp nhầm nhóm nhưng thực chất là mỹ phẩm
FORCE_KEEP = {"A000000253296"}  # Obge toning oil

# Sản phẩm nằm trong nhóm mỹ phẩm nhưng không phải mỹ phẩm
FORCE_DROP = {
    "A000000248026",  # khử mùi phòng
    "A000000261733",  # khử mùi phòng
    "A000000263630",  # máy tạo kiểu tóc
}


def is_cosmetic(goods_no, sess=None):
    """True nếu goodsNo là mỹ phẩm. Trả (bool, tên nhóm)."""
    if goods_no in FORCE_KEEP:
        return True, "FORCE_KEEP"
    if goods_no in FORCE_DROP:
        return False, "FORCE_DROP"
    d = _detail(goods_no, sess)
    up = ((d.get("standardCategory") or {}).get("upperCategoryName") or "")
    return (up in KEEP_UPPER), up


def _detail(goods_no, sess=None):
    from curl_cffi import requests
    own = sess is None
    if own:
        sess = requests.Session(impersonate="chrome124")
        sess.get("https://www.oliveyoung.co.kr/store/main/main.do", timeout=15)
    r = sess.get(f"https://www.oliveyoung.co.kr/goods/api/v1/detail?goodsNo={goods_no}",
                 timeout=25, headers={"Accept": "application/json"})
    return (r.json() or {}).get("data") or {}


def filter_items(items, sess=None, delay=1.05, key="goodsNo"):
    """Lọc list sản phẩm, giữ lại mỹ phẩm. Trả (kept, dropped)."""
    kept, dropped = [], []
    for it in items:
        g = it.get(key) if isinstance(it, dict) else it
        if not g:
            continue
        try:
            ok, up = is_cosmetic(g, sess)
        except Exception:
            kept.append(it)  # lỗi mạng thì giữ, job dọn sau sẽ xử lý
            time.sleep(delay)
            continue
        (kept if ok else dropped).append(it)
        time.sleep(delay)
    return kept, dropped
