import json, os, re, time, subprocess
from curl_cffi import requests

# 1. danh sách SKU OY đang bán
node = r'''
import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire('/Users/tan/tavy-korea/functions/package.json');const admin=require('firebase-admin');
admin.initializeApp({credential:admin.credential.cert(JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json')))});
const s=await admin.firestore().collection('products').get();const out=[];
s.forEach(d=>{const v=d.data();if(!d.id.startsWith('A0'))return;if(v.isActive===false||v.status==='archived')return;out.push({id:d.id,name:v.name_kr||'',img:v.productImage||'',images:v.images||[]});});
fs.writeFileSync('/tmp/oy_products.json',JSON.stringify(out));console.log(out.length);process.exit(0);'''
n = subprocess.run(['node', '--input-type=module', '-e', node], cwd='/Users/tan/tavy-korea', capture_output=True, text=True)
print('SKU OY:', n.stdout.strip(), n.stderr[-200:] if n.returncode else '')

prods = json.load(open('/tmp/oy_products.json'))
s = requests.Session(impersonate='chrome124')
report = []
ok = fail = skip = 0
for i, p in enumerate(prods, 1):
    gid = p['id']
    url = f'https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo={gid}'
    og = None
    for attempt in range(2):
        try:
            h = s.get(url, timeout=30, headers={'Accept-Language': 'ko-KR,ko;q=0.9'}).text
            m = re.search(r'<meta property="og:image" content="([^"]+)"', h)
            if m:
                og = m.group(1)
                break
            time.sleep(3)
        except Exception as e:
            time.sleep(3)
    if not og:
        fail += 1
        report.append({'id': gid, 'ok': False, 'err': 'no_og'})
        print(f'[{i}/{len(prods)}] {gid} FAIL no_og', flush=True)
        time.sleep(2)
        continue
    try:
        r = s.get(og, timeout=40, headers={'Referer': url, 'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8'})
        if r.status_code != 200 or len(r.content) < 2000:
            raise RuntimeError(f'img {r.status_code} {len(r.content)}')
        path = f'/Users/tan/tavy-korea/public/products/{gid}.jpg'
        tmp = path + '.new'
        open(tmp, 'wb').write(r.content)
        # convert sang jpg chuẩn (ảnh gốc có thể webp/png)
        from PIL import Image
        with Image.open(tmp) as im:
            im = im.convert('RGB')
            if im.width > 1200:
                im = im.resize((1200, round(im.height * 1200 / im.width)), getattr(Image, 'Resampling', Image).LANCZOS)
            im.save(path, 'JPEG', quality=92, optimize=True)
        os.remove(tmp)
        ok += 1
        report.append({'id': gid, 'ok': True, 'og': og, 'old': p['img']})
        print(f'[{i}/{len(prods)}] {gid} OK {og.split("/")[-1][:48]}', flush=True)
    except Exception as e:
        fail += 1
        report.append({'id': gid, 'ok': False, 'err': str(e)[:120]})
        print(f'[{i}/{len(prods)}] {gid} FAIL {str(e)[:80]}', flush=True)
    time.sleep(2.2)

json.dump(report, open('/Users/tan/tavy-korea/reports/oy_main_images.json', 'w'), ensure_ascii=False, indent=1)
print(f'DONE ok={ok} fail={fail}')
