import json, os, hashlib, sys
from concurrent.futures import ThreadPoolExecutor
from curl_cffi import requests

OUT = os.path.expanduser('~/.hermes/cache/scratch/oy_rev_imgs')
os.makedirs(OUT, exist_ok=True)
imgs = [x for x in json.load(open('reports/images_all.json')) if x['kind'] == 'review']
uniq = {}
for x in imgs:
    uniq.setdefault(x['url'], []).append(x['pid'])

todo = [(u, p) for u, p in uniq.items() if not os.path.exists(os.path.join(OUT, hashlib.md5(u.encode()).hexdigest() + '.img'))]
print(f'tổng {len(uniq)} url | cần tải {len(todo)}', flush=True)

def dl(item):
    u, pids = item
    fn = os.path.join(OUT, hashlib.md5(u.encode()).hexdigest() + '.img')
    for _ in range(2):
        try:
            r = requests.get(u, timeout=40, impersonate='chrome124',
                             headers={'Referer': 'https://www.oliveyoung.co.kr/', 'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8'})
            if r.status_code == 200 and len(r.content) > 500:
                open(fn, 'wb').write(r.content)
                return (u, fn, len(r.content))
        except Exception:
            pass
    return (u, None, 0)

ok = fail = 0
with ThreadPoolExecutor(max_workers=12) as ex:
    for i, (u, fn, size) in enumerate(ex.map(dl, todo), 1):
        if fn: ok += 1
        else: fail += 1
        if i % 200 == 0: print(f'{i}/{len(todo)} ok={ok} fail={fail}', flush=True)

json.dump({u: os.path.join(OUT, hashlib.md5(u.encode()).hexdigest() + '.img') for u in uniq}, open('reports/review_img_files.json', 'w'))
print(f'DONE ok={ok} fail={fail}')
