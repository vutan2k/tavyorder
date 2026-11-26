import json, re, time, sys
from curl_cffi import requests

manifest = json.load(open('server/catalog-150.json'))
targets = [x for x in manifest if x.get('source') == 'mall' and x.get('url') and x.get('firestoreId')]
s = requests.Session(impersonate="chrome124")
out = {}

for i, m in enumerate(targets, 1):
    url = m['url']
    fid = m['firestoreId']
    pd = re.search(r'product/([A-Z]{2}\d+)', url)
    if not pd:
        out[fid] = {"error": "no_pdno"}; continue
    pd = pd.group(1)
    rec = {"pdNo": pd, "url": url}
    for attempt in range(2):
        try:
            h = s.get(url, timeout=30, headers={"Accept-Language": "ko-KR,ko;q=0.9",
                                                 "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"}).text
            sm = re.search(r'"sitmNo":"([^"]+)"', h)
            if not sm:
                rec["error"] = f"no_sitm_len_{len(h)}"
                time.sleep(2); continue
            sitm = sm.group(1)
            rec["sitmNo"] = sitm
            api = f"https://pbf.lotteon.com/product/v2/detail/option/mapping/{pd}/{sitm}?trNo=LE10002&trGrpCd=LE&pdNo={pd}"
            r = s.get(api, timeout=30, headers={"Referer": url, "Accept": "application/json"})
            d = r.json()
            oi = (d.get('data') or {}).get('optionInfo') or {}
            lists = oi.get('optionList') or []
            mp = oi.get('optionMappingInfo') or {}
            variants = []
            for k, v in mp.items():
                variants.append({"key": k, "price": v.get('displayPrc'), "status": v.get('sitmNoSlStatCd'),
                                 "sitmNo": v.get('sitmNo')})
            opts = []
            for l in lists:
                opts.append({"title": l.get('title'), "options": [{"label": o.get('label'), "disabled": bool(o.get('disabled'))} for o in (l.get('options') or [])]})
            rec.update({"variants": variants, "optionLists": opts})
            rec.pop("error", None)
            break
        except Exception as e:
            rec["error"] = str(e)[:120]
            time.sleep(2)
    out[fid] = rec
    print(f"[{i}/{len(targets)}] {fid} {rec.get('error') or ('variants=%d' % len(rec.get('variants', [])))}", flush=True)
    time.sleep(1.2)

json.dump(out, open('reports/mall_variants.json', 'w'), ensure_ascii=False, indent=1)
ok = sum(1 for v in out.values() if not v.get('error'))
print(f"DONE ok={ok}/{len(out)}")
