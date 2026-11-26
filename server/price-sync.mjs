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
const OY_INTERVAL_MS = Number(process.env.OY_SWEEP_INTERVAL_MS || 20 * 60 * 1000);
const MALL_INTERVAL_MS = Number(process.env.MALL_SWEEP_INTERVAL_MS || 60 * 60 * 1000);
const args = process.argv.slice(2);
const ONCE = args.includes('--once');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1];
// --chunk=N: mỗi lượt chỉ cào N SKU, xoay vòng qua cursor -> rải tải, tránh 429
const CHUNK = Number((args.find((a) => a.startsWith('--chunk=')) || '').split('=')[1] || 0);
const CURSOR_FILE = new URL('./.oy-sweep-cursor.json', import.meta.url);

const oySkus = MANIFEST.filter((x) => x.source === 'oy' && x.goodsNo).map((x) => x.goodsNo);
const mallItems = MANIFEST.filter((x) => x.source === 'mall' && x.url);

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
    body: JSON.stringify({ goodsNo: batch }),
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
  if (ONLY === 'oy') return loop('oy', sweepOY, OY_INTERVAL_MS);
  if (ONLY === 'mall') return loop('mall', sweepMall, MALL_INTERVAL_MS);
  await Promise.all([loop('oy', sweepOY, OY_INTERVAL_MS), loop('mall', sweepMall, MALL_INTERVAL_MS)]);
})();
