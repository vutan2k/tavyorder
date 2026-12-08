// Bộ lọc mỹ phẩm dùng chung cho các script Node ghi sản phẩm lên Firestore.
// Olive Young chặn fetch thường (TLS fingerprint) nên phải gọi qua python + curl_cffi.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKER = join(HERE, '..', 'oy_cosmetic_check.py');

export const KEEP_UPPER = new Set([
  '기초화장품', // skincare
  '색조화장품', // makeup
  '헤어용품',   // hair care
  '바디용품',   // body care
  '프래그런스', // fragrance
  '미용소품',   // beauty tools
]);

function runChecker(goodsNo) {
  return new Promise((resolve) => {
    execFile('/usr/bin/python3', [CHECKER, goodsNo], { timeout: 30000, env: { ...process.env, PYTHONPATH: '' } },
      (err, stdout) => {
        if (err) return resolve(null);
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch {
          resolve(null);
        }
      });
  });
}

// true = mỹ phẩm, false = loại, null = không xác định được
export async function isCosmetic(goodsNo) {
  const r = await runChecker(goodsNo);
  if (!r || r.cosmetic === null || r.cosmetic === undefined) return null;
  return r.cosmetic;
}

export async function upperCategory(goodsNo) {
  const r = await runChecker(goodsNo);
  return r?.upper || '';
}

// Lọc list sản phẩm: giữ mỹ phẩm + trường hợp không xác định được.
export async function filterCosmeticItems(items, { key = 'goodsNo', delayMs = 300, log = console.log } = {}) {
  const kept = [];
  const dropped = [];
  for (const it of items) {
    const g = it?.[key];
    if (!g) continue;
    const ok = await isCosmetic(g);
    if (ok === false) {
      dropped.push(g);
      log(`⛔ Bỏ (không phải mỹ phẩm): ${g}`);
    } else {
      kept.push(it);
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return { kept, dropped };
}
