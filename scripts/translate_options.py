import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

ENV = '/Users/tan/.hermes/.env'
key = None
for line in open(ENV, encoding='utf-8'):
    if line.startswith('HERMES_CUSTOM_LOCALHOST_20128_API_KEY='):
        key = line.split('=', 1)[1].strip().strip('"').strip("'")
        break
assert key, 'no api key'

src = json.load(open('reports/options_ko.json'))
out_path = 'reports/options_vi.json'
try:
    out = json.load(open(out_path))
except Exception:
    out = {}

todo = [k for k in src if k not in out]
print(f'total {len(src)} | còn {len(todo)}', flush=True)

PROMPT = """Dịch tên phân loại sản phẩm mỹ phẩm Hàn Quốc sang tiếng Việt tự nhiên, ngắn gọn.
Quy tắc: giữ nguyên số/ml/g/ea/%, tên thương hiệu Latin, mã màu (001, 02...). Bỏ ký hiệu 마케팅 như [올영픽], [기획] thành nghĩa tương đương ngắn ("[Olive Young Pick]", "[Set]"). Không thêm giải thích.
Trả về DUY NHẤT JSON array dạng [{"i":<số>,"vi":"<bản dịch>"}], đúng số phần tử đầu vào.
Đầu vào:
"""

def chunk(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i+n]

batches = list(chunk(todo, 20))

def run(b):
    items = [{"i": j, "ko": k, "sp": src[k]["prod"][:60]} for j, k in enumerate(b)]
    body = {"model": "tan", "stream": False, "temperature": 0.1,
            "messages": [{"role": "user", "content": PROMPT + json.dumps(items, ensure_ascii=False)}]}
    for attempt in range(3):
        try:
            req = urllib.request.Request("http://127.0.0.1:20128/v1/chat/completions",
                                         data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
            d = json.load(urllib.request.urlopen(req, timeout=180))
            txt = d["choices"][0]["message"]["content"]
            m = re.search(r'\[.*\]', txt, re.S)
            arr = json.loads(m.group(0))
            res = {}
            for item in arr:
                j = int(item["i"])
                if 0 <= j < len(b):
                    res[b[j]] = str(item["vi"]).strip()
            return res
        except Exception as e:
            if attempt == 2:
                print('FAIL batch', b[0][:20], str(e)[:80], flush=True)
                return {}
            time.sleep(3)

done = 0
with ThreadPoolExecutor(max_workers=5) as ex:
    for res in ex.map(run, batches):
        out.update(res)
        done += 1
        if done % 5 == 0:
            json.dump(out, open(out_path, 'w'), ensure_ascii=False, indent=1)
            print(f'batch {done}/{len(batches)} | dịch {len(out)}', flush=True)

json.dump(out, open(out_path, 'w'), ensure_ascii=False, indent=1)
missing = [k for k in src if k not in out]
print(f'DONE dịch {len(out)}/{len(src)} | thiếu {len(missing)}')
