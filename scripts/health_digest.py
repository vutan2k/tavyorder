#!/usr/bin/env python3
"""Kiểm tra sức khoẻ tavyorder, in 1 dòng OK hoặc các dòng ALERT.

Chạy: env -u PYTHONPATH python3 scripts/health_digest.py
Cron 21:30 hằng ngày: chỉ nhắn Telegram khi có dòng ALERT.
"""
import json
import subprocess
import time
import urllib.request
import urllib.parse

ROOT = "/Users/tan/tavy-korea"
PROD = "https://tavyorder.vercel.app"
alerts = []
info = []


def jget(url, timeout=20):
    return json.load(urllib.request.urlopen(url, timeout=timeout))


# 1. price-api trên Mac
try:
    h = jget("http://127.0.0.1:8787/health", 10)
    age = h.get("newestCacheAgeSec") or 0
    cov = (h.get("optionsCoverage") or {}).get("pct")
    if age > 3 * 3600:
        alerts.append(f"price-api: cache cũ nhất {age // 60} phút")
    if cov is not None and cov < 98:
        alerts.append(f"price-api: options coverage {cov}%")
    info.append(f"price-api sống, cache {age // 60}p, options {cov}%")
except Exception as e:
    alerts.append(f"price-api CHẾT ({type(e).__name__})")

# 2. tunnel + proxy qua Vercel
try:
    p = jget(f"{PROD}/api/price/health", 25)
    if not p.get("ok"):
        alerts.append("proxy Vercel trả !ok")
    else:
        age = p.get("newestCacheAgeSec") or 0
        if age > 3 * 3600:
            alerts.append(f"proxy: dữ liệu cũ {age // 60} phút (tunnel có thể chết)")
except Exception as e:
    alerts.append(f"tunnel/proxy LỖI ({type(e).__name__})")

# 3. Firestore: sản phẩm live + manifest khớp
try:
    tok = subprocess.run(["python3", f"{ROOT}/scripts/adc_token.py"], capture_output=True, text=True, timeout=40).stdout.strip()
    base = "https://firestore.googleapis.com/v1/projects/tavyorder/databases/(default)/documents"
    hdr = {"Authorization": f"Bearer {tok}"}
    n = 0
    page = None
    while True:
        u = f"{base}/products?pageSize=300&mask.fieldPaths=goodsNo&mask.fieldPaths=status" + (f"&pageToken={urllib.parse.quote(page)}" if page else "")
        d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=30))
        for x in d.get("documents", []):
            f = x["fields"]
            if f.get("goodsNo") and (f.get("status", {}).get("stringValue") or "") != "archived":
                n += 1
        page = d.get("nextPageToken")
        if not page:
            break
    m = jget(f"{PROD}/api/price/manifest", 25)
    total = m.get("total") or len(m.get("items") or [])
    if total and abs(total - n) > 2:
        alerts.append(f"manifest {total} lệch products {n}")
    info.append(f"{n} SP, manifest {total}")
except Exception as e:
    alerts.append(f"Firestore lỗi ({type(e).__name__})")

# 4. launchd job của tavy
try:
    out = subprocess.run(["launchctl", "list"], capture_output=True, text=True, timeout=20).stdout
    jobs = [l for l in out.splitlines() if "com.tavy." in l]
    dead = []
    for j in ("priceapi", "oysync", "tunnel"):
        if f"com.tavy.{j}" not in out:
            dead.append(j)
    if dead:
        alerts.append("launchd thiếu: " + ", ".join(dead))
    info.append(f"{len(jobs)} job launchd")
except Exception as e:
    alerts.append(f"launchctl lỗi ({type(e).__name__})")

if alerts:
    print("ALERT | " + " || ".join(alerts))
else:
    # Cron chạy không LLM: im lặng khi mọi thứ bình thường.
    import os
    if os.environ.get("HEALTH_VERBOSE") == "1":
        print("OK | " + " | ".join(info))
