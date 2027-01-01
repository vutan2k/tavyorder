#!/usr/bin/env python3
"""Fetch live Olive Young price for one goodsNo. Prints JSON.

Session + cookie warmup là bắt buộc: request stateless bị Akamai 429 sau ~5 lần.
Cookie lưu tại ~/.cache/tavy/oy_cookies.json để tái sử dụng giữa các lần spawn.
"""
import json
import os
import random
import re
import sys
import time
from urllib.parse import urlencode

from curl_cffi import requests

COOKIE_FILE = os.path.expanduser("~/.cache/tavy/oy_cookies.json")
WARMUP_URL = "https://www.oliveyoung.co.kr/store/main/main.do"
BASE = "https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo="
SEARCH_API = "https://www.oliveyoung.co.kr/store/search/NewMainSearchApi.do"
SEARCH_PAGE = "https://www.oliveyoung.co.kr/store/search/getSearchMain.do"
HDR = {"Accept-Language": "ko-KR,ko;q=0.9", "Referer": WARMUP_URL}
SEARCH_HDR = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "X-Requested-With": "XMLHttpRequest",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "Origin": "https://www.oliveyoung.co.kr",
    "Referer": SEARCH_PAGE,
    "Accept-Language": "ko-KR,ko;q=0.9",
}


def load_cookies(session):
    try:
        for c in json.load(open(COOKIE_FILE)):
            session.cookies.set(c["name"], c["value"], domain=c.get("domain") or None, path=c.get("path") or "/")
        return True
    except Exception:
        return False


def save_cookies(session):
    try:
        os.makedirs(os.path.dirname(COOKIE_FILE), exist_ok=True)
        data = []
        for c in session.cookies.jar:
            data.append({"name": c.name, "value": c.value, "domain": c.domain, "path": c.path})
        json.dump(data, open(COOKIE_FILE, "w"))
    except Exception:
        pass


def extract_options(html):
    """Bóc mảng `options` nhúng trong RSC payload (Next.js) — mỗi phân loại có giá riêng.

    Trả về [{o: optionNumber, n: optionName, p: finalPrice, op: salePrice, s: soldOut}].
    """
    h = html.replace('\\"', '"')
    i = h.find('"options":[')
    if i < 0:
        return []
    j = h.find('[', i)
    depth = 0
    end = -1
    for k in range(j, min(len(h), j + 4_000_000)):
        c = h[k]
        if c == '[':
            depth += 1
        elif c == ']':
            depth -= 1
            if depth == 0:
                end = k
                break
    if end < 0:
        return []
    try:
        arr = json.loads(h[j:end + 1])
    except Exception:
        return []
    out = []
    for o in arr:
        price = o.get("finalPrice") if o.get("finalPrice") is not None else o.get("salePrice")
        if not price:
            continue
        out.append({
            "o": str(o.get("optionNumber") or ""),
            "n": (o.get("optionName") or "").strip()[:120],
            "p": int(price),
            "op": int(o.get("salePrice") or price),
            "s": bool(o.get("soldOutFlag")),
        })
    return out


def _detail_options(session, goods_no: str):
    """Fallback: HTML không nhúng options (RSC đổi layout) → hỏi API detail của OY."""
    try:
        r = session.get(
            f"https://www.oliveyoung.co.kr/goods/api/v1/detail?goodsNo={goods_no}",
            timeout=15,
            headers={"Accept": "application/json", "Referer": BASE + goods_no},
        )
        if r.status_code != 200:
            return []
        data = (r.json() or {}).get("data") or {}
        arr = data.get("options") or []
    except Exception:
        return []
    out = []
    for i, o in enumerate(arr):
        price = o.get("finalPrice") if o.get("finalPrice") is not None else o.get("salePrice")
        if not price:
            continue
        out.append({
            "o": str(o.get("optionNumber") or o.get("optionNo") or (i + 1)),
            "n": (o.get("optionName") or "").strip()[:120],
            "p": int(float(price)),
            "op": int(float(o.get("salePrice") or price)),
            "s": bool(o.get("soldOutFlag")),
        })
    return out


def _search_payload(goods_no: str, offset: int = 0) -> str:
    return urlencode({
        "query": goods_no, "reQuery": "", "rt": "",
        "collection": "OLIVE_GOODS,OLIVE_PLAN,OLIVE_EVENT,OLIVE_BRAND,OLIVE_QUICK_LINK",
        "listnum": 24, "startCount": offset,
        "sort": "RANK/DESC", "goods_sort": "WEIGHT/DESC,RANK/DESC",
        "disPlayCateId": "", "cateId": "", "cateId2": "",
        "sale_below_price": "", "sale_over_price": "",
        "brandCheck": "", "benefitCheck": "",
        **{f"attrCheck{i}": "" for i in range(5)},
        "typeChk": "thum", "onlyOneBrand": "", "quickYn": "N",
        "displayMediaTypes": "02",
    })


def search_fetch(goods_no: str, session=None, retry_429=False) -> dict:
    """Lấy giá + tồn kho qua API search (JSON nhỏ) thay vì tải HTML detail 84KB.

    Không trả options — dùng cho sweep giá hàng loạt; options vẫn lấy từ detail.
    """
    t0 = time.time()
    s = session or requests.Session(impersonate="chrome124")
    try:
        r = s.post(SEARCH_API, data=_search_payload(goods_no), headers=SEARCH_HDR,
                   allow_redirects=False, timeout=20)
        if r.status_code == 429 and retry_429:
            time.sleep(8)
            r = s.post(SEARCH_API, data=_search_payload(goods_no), headers=SEARCH_HDR,
                       allow_redirects=False, timeout=20)
    except Exception as e:
        return {"ok": False, "error": str(e)[:120], "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}
    if r.status_code != 200:
        return {"ok": False, "status": r.status_code, "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}
    try:
        payload = r.json()
        group = next(x for x in payload["Data"] if x.get("CollName") == "OLIVE_GOODS")
        rows = [x for x in (group.get("Result") or []) if x.get("GOODS_NO") == goods_no]
    except Exception:
        return {"ok": False, "error": "schema", "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}
    if not rows:
        # Search không còn trả SKU = ngừng bán/ẩn (khác 429/403).
        return {"ok": False, "error": "discontinued", "discontinued": True, "found": False,
                "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}
    row = rows[0]
    sale = row.get("SALE_PRC")
    norm = row.get("NORM_PRC")
    sup = row.get("SUP_PRC")
    if not isinstance(sale, int) or sale < 0:
        return {"ok": False, "error": "price_not_found", "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}
    # Trang search hiển thị giá gốc khi không giảm: SALE_PRC == NORM_PRC.
    if row.get("DSCNT_YN") == "N" and isinstance(sup, int) and sale == norm and sup:
        sale = sup
    origin = sup if isinstance(sup, int) and sup > sale else None
    return {
        "ok": True,
        "source": "oliveyoung-search",
        "goodsNo": goods_no,
        "salePrice": sale,
        "originPrice": origin,
        "soldOut": row.get("GOODS_SOUT_INFO") == "Y",
        "title": (row.get("GOODS_NM") or "").strip()[:80],
        "found": True,
        "total": group.get("TotalCount"),
        "ms": int((time.time() - t0) * 1000),
    }


def parse(html):
    sale = re.search(r'text-product-discount-price[^>]*><span>([0-9,]+)</span>', html)
    orig = re.search(r'text-product-original-price[^>]*><span>([0-9,]+)</span>', html)
    title = re.search(r'<meta property="og:title" content="([^"]+)"', html)
    image = re.search(r'<meta property="og:image" content="([^"]+)"', html)
    sale_price = int(sale.group(1).replace(",", "")) if sale else None
    origin_price = int(orig.group(1).replace(",", "")) if orig else None
    if origin_price and not sale_price:
        sale_price = origin_price
    sold_out = bool(re.search(r"(품절|일시품절|SOLD\s*OUT)", html[:120000])) and sale_price is None
    title_txt = title.group(1).replace(" | 올리브영", "").strip()[:80] if title else ""
    image_url = image.group(1).strip() if image else ""
    return sale_price, origin_price, sold_out, title_txt, image_url


def fetch(goods_no: str, session=None, warmup=True, retry_429=True) -> dict:
    t0 = time.time()
    url = BASE + goods_no
    own = session is None
    s = session or requests.Session(impersonate="chrome124")
    # KHÔNG nạp lại cookie cũ: cookie jar lưu từ session trước bị Akamai đánh dấu → 429
    # (đo 26/11/2026: fresh session 200, saved-cookie session 429 cùng thời điểm).
    had_cookie = False
    try:
        if warmup and (own and not had_cookie):
            s.get(WARMUP_URL, timeout=12, headers=HDR)
        r = s.get(url, timeout=15, headers=HDR)
        if r.status_code == 429 and retry_429:
            # 429 thường do session lạnh; giữ session và nghỉ dài thay vì bắn tiếp.
            time.sleep(8)
            r = s.get(url, timeout=15, headers=HDR)
    except Exception as e:
        return {"ok": False, "error": str(e)[:120], "goodsNo": goods_no}

    if r.status_code != 200:
        return {"ok": False, "status": r.status_code, "goodsNo": goods_no, "ms": int((time.time() - t0) * 1000)}

    save_cookies(s)
    sale_price, origin_price, sold_out, title, image_url = parse(r.text)
    if sale_price is None:
        discontinued = ("상품을 찾을 수 없어요" in r.text) or ("판매종료 또는 중지" in r.text)
        return {
            "ok": False,
            "error": "discontinued" if discontinued else ("sold_out" if sold_out else "price_not_found"),
            "discontinued": discontinued,
            "goodsNo": goods_no,
            "soldOut": sold_out or discontinued,
            "ms": int((time.time() - t0) * 1000),
            "url": url,
        }

    opts = extract_options(r.text)
    if not opts:
        opts = _detail_options(s, goods_no)

    # soldOut cấp sản phẩm phải suy từ TOÀN BỘ phân loại: sản phẩm hết hàng vẫn có giá
    # (regex 품절 chỉ đúng khi giá bị ẩn), nên logic cũ trả false sai cho SKU sold-out.
    if opts:
        sold_out = all(bool(o.get("s")) for o in opts)

    return {
        "ok": True,
        "source": "oliveyoung",
        "goodsNo": goods_no,
        "salePrice": sale_price,
        "originPrice": origin_price,
        "soldOut": sold_out,
        "title": title,
        "imageUrl": image_url,
        "options": opts,
        "ms": int((time.time() - t0) * 1000),
        "url": url,
    }


def batch(gap_ms: int = 2000):
    """Chế độ chạy dài: giữ 1 session ấm, đọc goodsNo từng dòng stdin, in JSON từng dòng stdout.

    Session mới cho mỗi SKU là nguyên nhân 429 (Akamai) — dùng chung 1 session với gap 2s
    thì 40/40 SKU OK (đo 26/11/2026). 429 giữa chừng thì nghỉ 60s rồi tiếp.
    """
    s = requests.Session(impersonate="chrome124")
    # Search API chặn fingerprint chrome124 (403), chỉ nhận "chrome".
    s_search = requests.Session(impersonate="chrome")
    search_n = 0
    try:
        s.get(WARMUP_URL, timeout=15, headers=HDR)
    except Exception:
        pass
    gap = max(200, gap_ms) / 1000.0
    for line in sys.stdin:
        g = line.strip()
        mode = "detail"
        if g.startswith("{"):
            try:
                o = json.loads(g)
                g = str(o.get("g") or o.get("goodsNo") or "").strip()
                mode = o.get("m") or "detail"
            except Exception:
                continue
        if not g:
            continue
        t0 = time.time()
        if mode == "search":
            out = search_fetch(g, session=s_search, retry_429=False)
            if out.get("status") == 403:
                # Session search bị Akamai chặn sau ~200 request → session mới là đủ.
                s_search = requests.Session(impersonate="chrome")
                out = search_fetch(g, session=s_search, retry_429=False)
            search_n += 1
            if search_n % 150 == 0:
                s_search = requests.Session(impersonate="chrome")
        else:
            out = fetch(g, session=s, warmup=False, retry_429=False)
        if out.get("status") == 429:
            # Session đã bị Akamai khoá: retry trên chính session này chỉ tốn 60s/SKU
            # rồi vẫn 429 (đo 6/12/2026: 29 SKU/30 phút, fail 100%).
            # Báo kết quả cho parent rồi thoát(3) để parent spawn session mới.
            sys.stdout.write(json.dumps(
                {"ok": False, "error": "rate_limited", "status": 429, "goodsNo": g},
                ensure_ascii=False) + "\n")
            sys.stdout.flush()
            sys.exit(3)
        out.setdefault("goodsNo", g)
        out["batchMs"] = int((time.time() - t0) * 1000)
        sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\n")
        sys.stdout.flush()
        time.sleep(gap * random.uniform(0.7, 1.3))


if __name__ == "__main__":
    if "--batch" in sys.argv:
        batch(int(os.environ.get("OY_GAP_MS", "2000")))
    else:
        out = fetch(sys.argv[1]) if len(sys.argv) > 1 else {"ok": False, "error": "goodsNo required"}
        print(json.dumps(out, ensure_ascii=False))
