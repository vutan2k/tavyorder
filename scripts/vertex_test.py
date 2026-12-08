#!/usr/bin/env python3
"""Test toàn diện Vertex AI qua SA key: token, model, quota, tiếng Việt."""
import base64
import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

SA = json.load(open(os.path.expanduser('~/.config/gcloud/vertex-sa-key.json')))
PROJ = SA['project_id']


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=')


def token():
    now = int(time.time())
    hdr = b64(json.dumps({"alg": "RS256", "typ": "JWT", "kid": SA.get("private_key_id")}).encode())
    clm = b64(json.dumps({
        "iss": SA["client_email"],
        "scope": "https://www.googleapis.com/auth/cloud-platform",
        "aud": "https://oauth2.googleapis.com/token",
        "iat": now, "exp": now + 3600,
    }).encode())
    msg = hdr + b'.' + clm
    f = tempfile.NamedTemporaryFile('w', suffix='.pem', delete=False)
    f.write(SA['private_key']); f.close()
    sig = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', f.name],
                         input=msg, stdout=subprocess.PIPE, check=True).stdout
    os.unlink(f.name)
    jwt = (msg + b'.' + b64(sig)).decode()
    req = urllib.request.Request(
        "https://oauth2.googleapis.com/token",
        data=urllib.parse.urlencode({
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": jwt}).encode(),
        headers={"Content-Type": "application/x-www-form-urlencoded"})
    r = json.load(urllib.request.urlopen(req, timeout=25))
    return r["access_token"], r.get("expires_in")


def call(tok, model, prompt, loc="global", max_out=300, temp=0.4):
    host = "aiplatform.googleapis.com" if loc == "global" else f"{loc}-aiplatform.googleapis.com"
    url = (f"https://{host}/v1/projects/{PROJ}/locations/{loc}"
           f"/publishers/google/models/{model}:generateContent")
    body = json.dumps({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"maxOutputTokens": max_out, "temperature": temp},
    }).encode()
    req = urllib.request.Request(url, data=body, headers={
        "Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    t0 = time.time()
    try:
        o = json.load(urllib.request.urlopen(req, timeout=90))
        dt = int((time.time() - t0) * 1000)
        cand = (o.get("candidates") or [{}])[0]
        parts = cand.get("content", {}).get("parts", [])
        txt = "".join(p.get("text", "") for p in parts).strip()
        return {"ok": True, "ms": dt, "text": txt,
                "finish": cand.get("finishReason"),
                "usage": o.get("usageMetadata", {}), "model": o.get("modelVersion")}
    except urllib.error.HTTPError as e:
        dt = int((time.time() - t0) * 1000)
        raw = e.read().decode()
        try:
            j = json.loads(raw)["error"]
            return {"ok": False, "ms": dt, "code": e.code, "status": j.get("status"),
                    "msg": j.get("message", "")[:180], "details": j.get("details")}
        except Exception:
            return {"ok": False, "ms": dt, "code": e.code, "msg": raw[:180]}


print("=" * 70)
print("SA:", SA["client_email"])
print("PROJECT:", PROJ)
tok, exp = token()
print(f"TOKEN: OK, len={len(tok)}, expires_in={exp}s")
print("=" * 70)

MODELS = ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon"]

print("\n--- 1) Liệt kê model khả dụng (thử v1beta1 global) ---")
for path in [f"https://aiplatform.googleapis.com/v1beta1/projects/{PROJ}/locations/global/publishers/google/models?pageSize=50",
             f"https://aiplatform.googleapis.com/v1/projects/{PROJ}/locations/global/publishers/google/models?pageSize=50"]:
    try:
        r = urllib.request.Request(path, headers={"Authorization": "Bearer " + tok})
        d = json.load(urllib.request.urlopen(r, timeout=30))
        names = [m.get("name", "").split("/")[-1] for m in d.get("publisherModels", d.get("models", []))]
        print("  OK", path.split("/v1")[1][:40], "->", len(names), "models:", names[:12])
        break
    except urllib.error.HTTPError as e:
        print(f"  {e.code} {path.split('/v1')[1][:40]}")

print("\n--- 2) Gọi từng model, 2 lần (stability) ---")
PROMPT = "Viết đúng 2 câu tiếng Việt giới thiệu nhóm cộng đồng người Việt ở Jecheon, Hàn Quốc."
for m in MODELS:
    for run in (1, 2):
        r = call(tok, m, PROMPT, max_out=400)
        if r["ok"]:
            u = r["usage"]
            print(f"  [{m} lần {run}] OK {r['ms']}ms finish={r['finish']} "
                  f"tok={u.get('promptTokenCount')}/{u.get('candidatesTokenCount')} "
                  f"thoughts={u.get('thoughtsTokenCount')} ver={r['model']}")
            print(f"     text({len(r['text'])}c): {r['text'][:150]!r}")
        else:
            print(f"  [{m} lần {run}] FAIL {r['code']} {r.get('status')} {r['ms']}ms: {r['msg']}")
        time.sleep(1)

print("\n--- 3) Kiểm tra tiếng Việt có dấu + JSON (dùng thật cho bot) ---")
JP = ('Trả về JSON thuần, không markdown: {"tieu_de": "...", "noi_dung": "...", '
      '"nguon": "..."}. Chủ đề: lớp tiếng Hàn miễn phí cho người Việt tại 제천, '
      'thời gian 10/12/2026, địa điểm Trung tâm Người nước ngoài 제천. '
      'Nội dung 80-120 chữ, giọng thân thiện, không bịa thêm số liệu.')
r = call(tok, "gemini-4-neon", JP, max_out=900, temp=0.3)
if r["ok"]:
    print(f"  OK {r['ms']}ms finish={r['finish']} tok={r['usage']}")
    print("  RAW:", r["text"][:400])
    try:
        j = json.loads(r["text"].strip().strip('`').replace('json\n', '', 1))
        print("  JSON PARSE: OK, keys =", list(j.keys()))
    except Exception as e:
        print("  JSON PARSE: FAIL", e)
else:
    print("  FAIL", r)

print("\n--- 4) Kiểm tra endpoint khu vực (us-central1) ---")
r = call(tok, "gemini-4-neon", "Say OK", loc="us-central1", max_out=20)
print("  us-central1:", "OK" if r["ok"] else f"FAIL {r['code']} {r['msg'][:80]}")

print("\n--- 5) Kiểm tra model cũ (xác nhận đã bị gỡ) ---")
for m in ["gemini-2.5-flash", "gemini-1.5-flash-002"]:
    r = call(tok, m, "Say OK", max_out=20)
    print(f"  {m}:", "OK" if r["ok"] else f"{r['code']} {r['msg'][:70]}")

print("\n" + "=" * 70)
print("XONG")
