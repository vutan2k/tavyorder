#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Hậu kiểm SKU trend: đếm SKU mới hôm nay, verify ảnh sau deploy, báo Telegram.

  --count-new       in số SKU ingestSource=trend có ingestedAt hôm nay
  --verify-images   ảnh 404 trên prod → isPublished=false + ingestState=image_missing
  --notify          gửi 1 dòng tổng kết
"""
import datetime
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

PROJECT = "tavyorder"
BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents"
REPO = "/Users/tan/tavy-korea"
PROD = "https://tavyorder.vercel.app"


def token():
    return subprocess.check_output(
        ["env", "-u", "PYTHONPATH", "python3", os.path.join(REPO, "scripts", "adc_token.py")],
        text=True).strip()


def fetch(tok):
    out, page = [], None
    while True:
        u = f"{BASE}/products?pageSize=300" + (f"&pageToken={page}" if page else "")
        d = json.loads(urllib.request.urlopen(
            urllib.request.Request(u, headers={"Authorization": "Bearer " + tok}), timeout=60).read())
        out += d.get("documents", [])
        page = d.get("nextPageToken")
        if not page:
            break
    return out


def val(x):
    if not x:
        return None
    k = next(iter(x))
    v = x[k]
    if k == "booleanValue":
        return v
    if k == "nullValue":
        return None
    return v


def patch(tok, gid, fields):
    body = json.dumps({"fields": {k: ({"booleanValue": v} if isinstance(v, bool) else {"stringValue": str(v)})
                                  for k, v in fields.items()}}).encode()
    mask = "&".join(f"updateMask.fieldPaths={urllib.parse.quote(k)}" for k in fields)
    req = urllib.request.Request(f"{BASE}/products/{gid}?{mask}", data=body, method="PATCH",
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=60).read()


def today_docs(tok):
    today = datetime.datetime.now().strftime("%Y-%m-%d")
    out = []
    for d in fetch(tok):
        f = d.get("fields", {})
        if (f.get("ingestSource") or {}).get("stringValue") != "trend":
            continue
        if str((f.get("ingestedAt") or {}).get("stringValue", "")).startswith(today):
            out.append({"id": d["name"].rsplit("/", 1)[-1],
                        "image": (f.get("productImage") or {}).get("stringValue", ""),
                        "published": val(f.get("isPublished")),
                        "name": (f.get("name") or {}).get("stringValue", "")[:60]})
    return out


def telegram(text):
    try:
        env = {}
        for line in open(os.path.expanduser("~/.hermes/.env"), encoding="utf-8"):
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.strip().split("=", 1)
                env[k] = v.strip().strip('"').strip("'")
        tok = env.get("TELEGRAM_BOT_TOKEN")
        chat = env.get("TELEGRAM_HOME_CHANNEL") or "8575761420"
        if not tok:
            return
        data = urllib.parse.urlencode({"chat_id": chat, "text": text,
                                       "disable_web_page_preview": "true"}).encode()
        urllib.request.urlopen(f"https://api.telegram.org/bot{tok}/sendMessage", data=data, timeout=20)
    except Exception as e:
        print("telegram skip", str(e)[:80])


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "--count-new"
    tok = token()
    docs = today_docs(tok)
    if mode == "--count-new":
        print(len(docs))
        return
    if mode == "--verify-images":
        bad, pending, ok = [], [], 0
        for d in docs:
            img = d["image"] or ""
            if not img.startswith("/"):
                local = f"/products/{d['id']}.jpg"
                if os.path.exists(REPO + "/public" + local):
                    patch(tok, d["id"], {"productImage": local, "thumbnailUrl": local})
                    img = local
                else:
                    bad.append(d)
                    continue
            good = False
            for _ in range(3):
                try:
                    r = urllib.request.urlopen(f"{PROD}{img}", timeout=20)
                    if r.status == 200 and len(r.read()) > 2000:
                        good = True
                        break
                except Exception:
                    pass
                time.sleep(4)
            if good:
                ok += 1
            elif os.path.exists(REPO + "/public" + img):
                # ảnh có trên repo nhưng deploy chưa propagate → KHÔNG unpublish oan
                pending.append(d)
            else:
                bad.append(d)
        for d in bad:
            patch(tok, d["id"], {"isPublished": False, "ingestState": "image_missing"})
        print(json.dumps({"checked": len(docs), "ok": ok, "deploy_pending": len(pending),
                          "unpublished": len(bad)}, ensure_ascii=False))
        return
    if mode == "--notify":
        pub = [d for d in docs if d["published"] is True]
        msg = f"Trend OY: +{len(docs)} SKU, publish {len(pub)}"
        if docs:
            msg += "\n" + "\n".join(f"- {d['name']}" for d in docs[:6])
        telegram(msg)
        print(msg)
        return
    print("unknown mode", mode)


if __name__ == "__main__":
    sys.exit(main())
