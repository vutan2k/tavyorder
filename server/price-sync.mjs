/**
 * TAVY KOREA — Price Sync Worker
 *  - OY:  đẩy danh sách 166 SKU vào /refresh-oy (worker 1 session trong price-api, ưu tiên khách).
 *  - Mall: cào 46 SKU qua /price?force=1 (Playwright), mỗi 60 phút.
 *
 *   node server/price-sync.mjs            # chạy liên tục
 *   node server/price-sync.mjs --once     # 1 lượt cả hai
 *   node server/price-sync.mjs --only=oy|mall
 */
import fs from 'node:fs';
import { execFile } from 'node:child_process';

const API = process.env.PRICE_API || 'http://127.0.0.1:8787';
const MANIFEST = JSON.parse(fs.readFileSync(new URL('./catalog-150.json', import.meta.url), 'utf8'));
const OY_INTERVAL_MS = Number(process.env.OY_SWEEP_INTERVAL_MS || 45 * 60 * 1000);
const MALL_INTERVAL_MS = Number(process.env.MALL_SWEEP_INTERVAL_MS || 60 * 60 * 1000);
const args = process.argv.slice(2);
const ONCE = args.includes('--once');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1];
// --chunk=N: mỗi lượt chỉ cào N SKU, xoay vòng qua cursor -> rải tải, tránh 429
const CHUNK = Number((args.find((a) => a.startsWith('--chunk=')) || '').split('=')[1] || 0);
const CURSOR_FILE = new URL('./.oy-sweep-cursor.json', import.meta.url);

const oyManifestSkus = MANIFEST.filter((x) => x.source === 'oy' && x.goodsNo).map((x) => x.goodsNo);
let oySkus = oyManifestSkus;
const mallItems = MANIFEST.filter((x) => x.source === 'mall' && x.url);

// Offer phụ (goodsNo thay thế khi OY xoay promo) nằm trong products.offers.
// Đọc public REST để sweep luôn có mirror cho offer mới.
async function refreshOySkus() {
  const extra = new Set();
  const base = 'https://firestore.googleapis.com/v1/projects/tavyorder/databases/(default)/documents/products';
  let pageToken = '';
  try {
    do {
      const url = `${base}?pageSize=300&mask.fieldPaths=offers&mask.fieldPaths=status&mask.fieldPaths=isPublished&mask.fieldPaths=isActive${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`http_${r.status}`);
      const d = await r.json();
      for (const doc of d.documents || []) {
        // chỉ lấy offer của sản phẩm đang bán (bỏ archived/ngừng publish)
        const f = doc?.fields || {};
        if (f?.status?.stringValue === 'archived') continue;
        if (f?.isPublished?.booleanValue === false) continue;
        if (f?.isActive?.booleanValue === false) continue;
        const vals = doc?.fields?.offers?.arrayValue?.values || [];
        for (const v of vals) {
          const g = v?.mapValue?.fields?.goodsNo?.stringValue;
          if (g) extra.add(g);
        }
      }
      pageToken = d.nextPageToken || '';
    } while (pageToken);
    oySkus = [...new Set([...oyManifestSkus, ...extra])];
    // rank-first: SKU có rank OY được cào đầu mỗi chu kỳ → hàng hot tươi hơn phần long-tail
    try {
      const ranks = new Map();
      let pt = '';
      do {
        const u = `${base}?pageSize=300&mask.fieldPaths=rank${pt ? `&pageToken=${encodeURIComponent(pt)}` : ''}`;
        const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
        const d = await r.json();
        for (const doc of d.documents || []) {
          const rk = doc?.fields?.rank?.integerValue;
          if (rk) ranks.set(doc.name.split('/').pop(), Number(rk));
        }
        pt = d.nextPageToken || '';
      } while (pt);
      const ranked = oySkus.filter((s) => ranks.get(s)).sort((a, b) => ranks.get(a) - ranks.get(b));
      const rest = oySkus.filter((s) => !ranks.get(s)).sort(() => Math.random() - 0.5);
      oySkus = [...ranked, ...rest];
      log(`rank-first: ${ranked.length} SKU có rank trước, ${rest.length} SKU xoay vòng ngẫu nhiên`);
    } catch (e) {
      log(`rank sort skip: ${String(e).slice(0, 80)}`);
    }
    log(`offers: ${extra.size} goodsNo phụ, tổng sweep ${oySkus.length}`);
  } catch (e) {
    log(`offers load fail: ${String(e).slice(0, 100)} (giữ ${oySkus.length})`);
  }
}

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

function takeChunk() {
  if (!CHUNK || CHUNK >= oySkus.length) return oySkus;
  let pos = 0;
  try { pos = Number(JSON.parse(fs.readFileSync(CURSOR_FILE, 'utf8')).pos) || 0; } catch {}
  const list = [];
  for (let i = 0; i < CHUNK; i++) list.push(oySkus[(pos + i) % oySkus.length]);
  try { fs.writeFileSync(CURSOR_FILE, JSON.stringify({ pos: (pos + CHUNK) % oySkus.length, at: new Date().toISOString() })); } catch {}
  return list;
}

async function sweepOY() {
  const t0 = Date.now();
  const batch = takeChunk();
  const r = await fetch(`${API}/refresh-oy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ goodsNo: batch, mode: 'search' }),
    signal: AbortSignal.timeout(20000),
  });
  const d = await r.json();
  log(`OY queued=${d.queued ?? 0}/${batch.length} (chunk=${CHUNK || 'all'}, total=${oySkus.length}) in ${Math.round((Date.now() - t0) / 1000)}s`);
  return d;
}

async function sweepMall() {
  const t0 = Date.now();
  let ok = 0, err = 0;
  for (const item of mallItems) {
    try {
      const r = await fetch(`${API}/price?url=${encodeURIComponent(item.url)}&force=1`, { signal: AbortSignal.timeout(90000) });
      const d = await r.json();
      if (d.ok) ok++; else { err++; log(`ERR mall ${item.firestoreId} ${d.error || ''}`); }
    } catch (e) {
      err++; log(`ERR mall ${item.firestoreId} ${String(e).slice(0, 80)}`);
    }
  }
  log(`mall done in ${Math.round((Date.now() - t0) / 1000)}s | ok=${ok} err=${err}`);
  if (ok > 0) {
    await new Promise((res) => {
      execFile(process.execPath, ['scripts/sync_mall_from_cache.mjs', '--apply'], { cwd: process.cwd(), timeout: 180000 }, (e, so) => {
        if (e) log(`mall catalog-sync fail: ${String(e).slice(0, 100)}`);
        else log(`mall catalog-sync: ${(so.trim().split('\n').pop() || '').slice(0, 80)}`);
        res();
      });
    });
  }
  return { ok, err };
}

async function loop(name, fn, intervalMs) {
  for (;;) {
    try { await fn(); } catch (e) { log(`${name} sweep failed: ${String(e).slice(0, 120)}`); }
    if (ONCE) return;
    log(`${name} next in ${Math.round(intervalMs / 60000)}m`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

(async () => {
  await refreshOySkus();
  setInterval(refreshOySkus, 60 * 60 * 1000).unref?.();
  if (ONLY === 'oy') return loop('oy', sweepOY, OY_INTERVAL_MS);
  if (ONLY === 'mall') return loop('mall', sweepMall, MALL_INTERVAL_MS);
  await Promise.all([loop('oy', sweepOY, OY_INTERVAL_MS), loop('mall', sweepMall, MALL_INTERVAL_MS)]);
})();
