#!/usr/bin/env python3
"""Nạp SKU OY mới (reports/oy_new.json) vào web: dịch VI, tải ảnh, ghi Firestore + manifest.

  python3 scripts/ingest_new_oy.py            # dry-run: dịch + ảnh, in mẫu
  python3 scripts/ingest_new_oy.py --apply    # ghi thật
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from curl_cffi import requests

REPO = "/Users/tan/tavy-korea"
PROJECT = "tavyorder"
SRC = os.path.join(REPO, "reports", "oy_new.json")
TRANS = os.path.join(REPO, "reports", "oy_new_trans.json")
MANIFEST = os.path.join(REPO, "server", "catalog-150.json")
SELLABLE = os.path.join(REPO, "server", "catalog-sellable.json")
ALLCAT = os.path.join(REPO, "public", "data", "all_products_catalog.json")
PRODUCTS_DIR = os.path.join(REPO, "public", "products")
sys.path.insert(0, os.path.join(REPO, "scripts"))
from oy_cosmetics_filter import KEEP_UPPER  # noqa: E402

CAT_VI = {
    "skincare": "Chăm sóc da",
    "makeup": "Trang điểm",
    "mask": "Mặt nạ",
    "hair_body": "Body & Hair",
    "fragrance": "Nước hoa",
}


def token():
    return subprocess.check_output(
        ["python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True,
        env={**os.environ, "PYTHONPATH": ""},
    ).strip()


def r9(prompt, max_tokens=1600):
    env = open("/Users/tan/.hermes/.env").read()
    key = re.search(r"OPENAI_API_KEY=(\S+)", env).group(1)
    req = urllib.request.Request(
        "http://127.0.0.1:20128/v1/chat/completions",
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
        data=json.dumps({
            "model": "tanlam", "stream": False, "max_tokens": max_tokens, "temperature": 0.1,
            "messages": [{"role": "user", "content": prompt}],
        }).encode(),
    )
    d = json.load(urllib.request.urlopen(req, timeout=120))
    return d["choices"][0]["message"]["content"]


def jparse(txt):
    m = re.search(r"[\[{].*[\]}]", txt, re.DOTALL)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def translate_products(batch):
    lines = "\n".join(
        f"{i+1}. brand_kr={b.get('brand_kr','')} | {b['title_kr']}" for i, b in enumerate(batch)
    )
    prompt = (
        "Dịch tên sản phẩm mỹ phẩm Hàn Quốc sang tiếng Việt cho shop order hộ Olive Young. "
        "Giữ tên thương hiệu ở dạng Latin (romanize nếu là Hangul, vd 토리든 -> Torriden, 넘버즈인 -> Numbuzin). "
        "Giữ dung tích/số lượng, bỏ tag marketing trong ngoặc vuông, bỏ 기획/증정/리필. "
        "Trả về JSON array đúng thứ tự, mỗi item: "
        '{"i": số, "name_vi": "...", "brand_vi": "...", "category": "skincare|makeup|mask|hair_body|fragrance", '
        '"subCategory": "toner|serum|cream|cleanser|sunscreen|mask|lip|base|eye|hair|body|etc"}\n\n'
        + lines
    )
    arr = jparse(r9(prompt))
    out = {}
    if isinstance(arr, list):
        for o in arr:
            i = o.get("i")
            if isinstance(i, int) and 1 <= i <= len(batch):
                out[batch[i - 1]["goodsNo"]] = o
    return out


def translate_options(names):
    lines = "\n".join(f"{i+1}. {n}" for i, n in enumerate(names))
    prompt = (
        "Dịch tên phân loại sản phẩm mỹ phẩm Hàn sang tiếng Việt cho khách Việt. "
        "Dịch nghĩa đầy đủ sang tiếng Việt (màu: Candy Coral -> San hô kẹo; Blurring -> làm mờ; Glow -> căng bóng), "
        "giữ nguyên số hiệu màu/mã (21C, 15N, 08), giữ tên dòng sản phẩm Latin nếu là tên riêng, "
        "bỏ 기획/증정/리필/택1/단독. "
        'Trả về JSON array đúng thứ tự: [{"i":1,"vi":"..."}]\n\n' + lines
    )
    arr = jparse(r9(prompt, max_tokens=2400))
    out = {}
    if isinstance(arr, list):
        for o in arr:
            i = o.get("i")
            if isinstance(i, int) and 1 <= i <= len(names) and o.get("vi"):
                out[i - 1] = o["vi"]
    return out


def download(url, gid):
    if not url:
        return False
    path = os.path.join(PRODUCTS_DIR, f"{gid}.jpg")
    try:
        r = requests.get(url, impersonate="chrome124", timeout=40)
    except Exception:
        return False
    if r.status_code != 200 or len(r.content) < 3000:
        return False
    raw = path + ".raw"
    open(raw, "wb").write(r.content)
    try:
        from PIL import Image
        im = Image.open(raw).convert("RGB")
        w, h = im.size
        s = min(w, h)
        im = im.crop(((w - s) // 2, (h - s) // 2, (w + s) // 2, (h + s) // 2))
        resample = getattr(Image, "Resampling", Image).LANCZOS
        im = im.resize((1000, 1000), resample)
        im.save(path, "JPEG", quality=88, optimize=True)
        os.remove(raw)
    except Exception:
        os.replace(raw, path)
    return True


def calc_vnd(krw, rate, fee):
    # khớp calculateVndPrice() phía web: làm tròn đồng, không làm tròn nghìn
    return int(round(krw * rate * (1 + fee / 100)))


def fs_value(v):
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, float):
        return {"doubleValue": v}
    if v is None:
        return {"nullValue": None}
    if isinstance(v, list):
        return {"arrayValue": {"values": [fs_value(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: fs_value(x) for k, x in v.items()}}}
    return {"stringValue": str(v)}


def patch_doc(tok, gid, doc):
    # updateMask: chỉ ghi các field gửi lên, KHÔNG thay thế toàn bộ document.
    mask = "&".join(f"updateMask.fieldPaths={urllib.parse.quote(k)}" for k in doc)
    u = (f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/products/{gid}"
         f"?{mask}")
    body = json.dumps({"fields": {k: fs_value(v) for k, v in doc.items()}}).encode()
    req = urllib.request.Request(
        u, data=body, method="PATCH",
        headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"},
    )
    urllib.request.urlopen(req, timeout=60).read()


def _num(x):
    if not x:
        return None
    return float(x.get("doubleValue") or x.get("integerValue") or x.get("stringValue") or 0)


def get_rates(tok):
    u = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/system_config/rates"
    d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"Authorization": "Bearer " + tok})))
    f = d["fields"]
    rate = _num((f.get("KRW") or {}).get("mapValue", {}).get("fields", {}).get("rate")) or 19.5
    fee = _num(f.get("serviceFeePercent")) or 20
    return rate, fee


def oy_upper_category(gid):
    """Ngành chuẩn OY (standardCategory.upperCategoryName). Rỗng = không xác định."""
    try:
        r = requests.get(
            f"https://www.oliveyoung.co.kr/goods/api/v1/detail?goodsNo={gid}",
            timeout=20, impersonate="chrome124",
            headers={"Accept": "application/json",
                     "Referer": "https://www.oliveyoung.co.kr/store/main/main.do"})
        d = (r.json() or {}).get("data") or {}
        return ((d.get("standardCategory") or {}).get("upperCategoryName") or "").strip()
    except Exception:
        return ""


def main():
    apply = "--apply" in sys.argv
    max_add = 0
    for a in sys.argv:
        if a.startswith("--max="):
            max_add = int(a.split("=", 1)[1] or 0)
    data = json.load(open(SRC))
    data = [x for x in data if x.get("salePrice") and x.get("options")]
    print(f"{len(data)} SKU nguồn")

    trans = json.load(open(TRANS)) if os.path.exists(TRANS) else {}
    need = [x for x in data if x["goodsNo"] not in trans]
    for i in range(0, len(need), 6):
        b = need[i:i + 6]
        try:
            trans.update(translate_products(b))
        except Exception as e:
            print("translate fail", str(e)[:100])
        json.dump(trans, open(TRANS, "w"), ensure_ascii=False, indent=1)
        print(f"dịch tên {min(i + 6, len(need))}/{len(need)}")
        time.sleep(0.5)

    # dịch option
    ocache_path = os.path.join(REPO, "reports", "oy_new_opt_trans.json")
    ocache = json.load(open(ocache_path)) if os.path.exists(ocache_path) else {}
    for x in data:
        gid = x["goodsNo"]
        names = [o["n"] for o in x["options"]]
        if gid in ocache:
            continue
        got = {}
        for i in range(0, len(names), 25):
            chunk = names[i:i + 25]
            try:
                res = translate_options(chunk)
            except Exception as e:
                print("opt translate fail", gid, str(e)[:80])
                res = {}
            for k, v in res.items():
                got[k + i] = v
        if got:
            ocache[gid] = got
            json.dump(ocache, open(ocache_path, "w"), ensure_ascii=False, indent=1)
            print("dịch option", gid, len(got), "/", len(names))

    if not apply:
        k = data[0]["goodsNo"]
        print("dry-run. mẫu:", json.dumps({"p": trans.get(k), "o": list((ocache.get(k) or {}).items())[:2]}, ensure_ascii=False))
        return

    tok = token()
    rate, fee = get_rates(tok)
    print("rates", rate, fee)

    manifest = json.load(open(MANIFEST))
    sellable = json.load(open(SELLABLE))
    allcat = json.load(open(ALLCAT))
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    added = 0
    for x in data:
        gid = x["goodsNo"]
        up = x.get("upper") or oy_upper_category(gid)
        if not up:
            print("skip không xác định ngành", gid)
            continue
        if up not in KEEP_UPPER:
            print("skip loại hàng", gid, up)
            continue
        time.sleep(1)
        tr = trans.get(gid) or {}
        name_vi = tr.get("name_vi") or x["title_kr"]
        brand_vi = tr.get("brand_vi") or x.get("brand_kr") or ""
        cat = tr.get("category") if tr.get("category") in CAT_VI else "skincare"
        sub = tr.get("subCategory") or "etc"
        img = f"/products/{gid}.jpg"
        has_img = download(x.get("ogImage"), gid)

        opts = []
        otr = {int(k): v for k, v in (ocache.get(gid) or {}).items()}
        for i, o in enumerate(x["options"]):
            krw = int(o.get("p") or x["salePrice"])
            vi = otr.get(i) or ""
            if not vi.strip():
                vi = name_vi if not o["n"].strip() else o["n"]
            opts.append({
                "id": str(i + 1),
                "name": vi,
                "name_vi": vi,
                "name_kr": o["n"],
                "price_krw": krw,
                "price_vnd": calc_vnd(krw, rate, fee),
                "isSoldOut": bool(o.get("s")),
                "is_sold_out": bool(o.get("s")),
                "imageUrl": img if has_img else "",
                "origin_price_krw": int(o.get("op") or krw),
                "live_option_no": str(o.get("o") or i + 1),
                "match_type": "option_no",
                "synced_at": now,
                "live_missing": False,
                "isAvailable": not bool(o.get("s")),
            })
        live = [o for o in opts if not o["isSoldOut"]]
        krw = min((o["price_krw"] for o in live), default=x["salePrice"])
        orig_krw = int(x.get("originPrice") or krw)
        avail = bool(live)

        publishable = bool(has_img and name_vi and len(name_vi.strip()) >= 8 and opts and krw > 0)
        doc = {
            "id": gid, "goodsNo": gid, "firestoreId": gid,
            "name": name_vi, "name_vi": name_vi, "name_kr": x["title_kr"], "nameKr": x["title_kr"],
            "title": name_vi,
            "brand": brand_vi, "brand_vi": brand_vi, "brand_kr": x.get("brand_kr", ""),
            "brandKr": x.get("brand_kr", ""),
            "category": cat, "category_vi": CAT_VI[cat], "subCategory": sub,
            "categoryPath": f"{CAT_VI[cat]} > {sub} > {sub}",
            "rank": x.get("oyRank"),
            "foreignPrice": krw, "price": krw, "salePrice": krw,
            "originPrice": orig_krw, "originalPrice": orig_krw, "originalPriceWon": orig_krw,
            "priceVnd": calc_vnd(krw, rate, fee),
            "originalPriceVnd": calc_vnd(orig_krw, rate, fee),
            "appliedKrwRate": rate, "appliedServiceFeePercent": fee,
            "discountRate": (f"{round((1 - krw / orig_krw) * 100)}%" if orig_krw > krw else "0%"),
            "productImage": img if has_img else "",
            "thumbnailUrl": img if has_img else "",
            "images": [img] if has_img else [],
            "optionsCount": len(opts), "hasOptions": len(opts) > 0,
            "description": f"{name_vi} - {brand_vi} chính hãng, order tại Olive Young Hàn Quốc.",
            "usage": "Sử dụng theo hướng dẫn trên bao bì sản phẩm.",
            "status": "available" if avail else "out_of_stock",
            "isAvailable": avail, "isSoldOut": not avail, "is_sold_out": not avail,
            "isDiscontinued": False, "isPublished": publishable, "isHighEnd": False, "isChallenge": False,
            "ingestState": "published" if publishable else "draft",
            "ingestSource": "trend",
            "ingestedAt": now,
            "publishedAt": now if publishable else None,
            "origin": "KR", "storageProvider": "local",
            "productUrl": x.get("url") or f"https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo={gid}",
            "createdAt": now, "updatedAt": now, "lastAuditedAt": now,
            "reviewsCount": 0, "optionsSyncedAt": now,
            "options": opts,
        }
        if not avail:
            print("skip hết hàng toàn bộ", gid)
            continue
        try:
            patch_doc(tok, gid, doc)
        except Exception as e:
            print("write fail", gid, str(e)[:100])
            continue
        if not any(m.get("firestoreId") == gid for m in manifest):
            manifest.append({
                "firestoreId": gid, "source": "oy", "goodsNo": gid,
                "brand": brand_vi, "name": name_vi,
            })
        if gid not in sellable.get("ids", []):
            sellable.setdefault("ids", []).append(gid)
        if isinstance(allcat, list) and not any(p.get("id") == gid for p in allcat):
            allcat.append({"id": gid, "name": name_vi, "brand": brand_vi,
                           "priceVnd": doc["priceVnd"], "image": doc["productImage"],
                           "foreignPrice": krw, "price": krw, "salePrice": krw,
                           "originalPrice": orig_krw, "appliedKrwRate": rate,
                           "appliedServiceFeePercent": fee})
        added += 1
        print(f"OK {gid} {name_vi[:50]} | {len(opts)} opt | {doc['priceVnd']}đ img={has_img} path={doc['productImage']}")
        if max_add and added >= max_add:
            print(f"đạt giới hạn {max_add} SKU/ngày")
            break

    json.dump(manifest, open(MANIFEST, "w"), ensure_ascii=False, indent=2)
    json.dump(sellable, open(SELLABLE, "w"), ensure_ascii=False, indent=1)
    json.dump(allcat, open(ALLCAT, "w"), ensure_ascii=False, indent=1)
    print(f"DONE thêm {added} SKU | manifest {len(manifest)}")


if __name__ == "__main__":
    main()
