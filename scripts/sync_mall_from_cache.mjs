#!/usr/bin/env node
/**
 * Đồng bộ giá mall (Lotteon) từ price_cache vào products.
 * Mall chỉ trả 1 giá/URL -> gán cho option gần nhất (±20%), rồi tính lại giá base = option rẻ nhất.
 *   node scripts/sync_mall_from_cache.mjs [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const APPLY = process.argv.includes('--apply');
const require = createRequire(path.resolve('functions/package.json'));
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json', 'utf8'))) });
const db = admin.firestore();

const ratesDoc = await db.collection('system_config').doc('rates').get();
const rates = ratesDoc.exists ? ratesDoc.data() : {};
const rate = Number(rates?.KRW?.rate) || 19.5;
const fee = Number(rates?.serviceFeePercent ?? 5);
const vndFor = (k) => Math.round((Number(k) * rate * (1 + fee / 100)) / 1000) * 1000;

const manifest = JSON.parse(fs.readFileSync('server/catalog-150.json', 'utf8'));
const mall = manifest.filter((x) => x.source === 'mall' && x.url && x.firestoreId);

const snap = await db.collection('price_cache').get();
const byUrl = new Map();
snap.forEach((d) => {
  const v = d.data();
  if (String(v.key).startsWith('mall:') && v.priceKrw) byUrl.set(String(v.key).slice(5), v);
});

let n = 0, changed = 0;
const updates = [];
for (const m of mall) {
  const live = byUrl.get(m.url);
  if (!live) continue;
  const doc = await db.collection('products').doc(m.firestoreId).get();
  if (!doc.exists) continue;
  const p = doc.data();
  if (p.status === 'archived' || p.isActive === false) continue;
  n++;
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => ({ ...o }));
  // bỏ qua option đã ẩn (không có giá Lotteon kiểm chứng)
  const visibleIdx = new Set(options.map((o, i) => (o.isAvailable !== false ? i : -1)).filter((i) => i >= 0));
  // 1 option -> chắc chắn cùng sản phẩm; nhiều size -> chỉ nhận khi lệch <= 8% để tránh gán nhầm size
  const maxDiff = options.length === 1 ? Infinity : 0.08;
  let idx = -1, best = Infinity;
  options.forEach((o, i) => {
    if (!visibleIdx.has(i)) return;
    const diff = Math.abs(Number(o.price_krw) - live.priceKrw) / Math.max(Number(o.price_krw) || 1, 1);
    if (diff < best && diff <= maxDiff) { best = diff; idx = i; }
  });
  if (idx < 0 && options.length === 1) idx = 0;
  // mọi option cùng giá (chỉ khác màu) -> áp live cho tất cả
  const prices = options.filter((_, i) => visibleIdx.has(i)).map((o) => Number(o.price_krw)).filter((x) => x > 0);
  const samePrice = prices.length > 1 && prices.every((x) => Math.abs(x - live.priceKrw) / Math.max(live.priceKrw, 1) <= 0.08);
  if (idx < 0 && samePrice) idx = 0;
  if (idx < 0) { console.log(`${m.firestoreId} | bỏ qua: live ${live.priceKrw} không khớp size nào`); continue; }
  const targets = samePrice ? [...visibleIdx] : [idx];
  for (const i of targets) {
    const o = options[i];
    o.price_krw = Number(live.priceKrw);
    o.price_vnd = vndFor(live.priceKrw);
    o.origin_price_krw = Number(live.originPriceKrw) || o.origin_price_krw || null;
    o.is_sold_out = Boolean(live.soldOut);
    o.isSoldOut = Boolean(live.soldOut);
    o.synced_at = new Date().toISOString();
    o.match_type = 'mall_live';
  }
  const baseKrw = Math.min(...options.filter((_, i) => visibleIdx.has(i)).map((o) => Number(o.price_krw) || Infinity).filter(Number.isFinite));
  const patch = { options, optionsSyncedAt: new Date().toISOString() };
  if (Number.isFinite(baseKrw)) {
    patch.foreignPrice = baseKrw;
    patch.price = baseKrw;
    patch.salePrice = baseKrw;
    patch.priceVnd = vndFor(baseKrw);
    patch.appliedKrwRate = rate;
  }
  const before = JSON.stringify(p.options || []);
  if (before !== JSON.stringify(options) || Number(p.foreignPrice) !== baseKrw) {
    changed++;
    updates.push({ id: m.firestoreId, patch });
    console.log(`${m.firestoreId} | ${(p.name_kr || '').slice(0, 30)} | live ${live.priceKrw} -> opt#${idx} | base ${p.foreignPrice} -> ${baseKrw}`);
  }
}
console.log(`checked ${n} mall products, thay đổi ${changed}`);
if (APPLY) {
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + 400)) batch.update(db.collection('products').doc(u.id), u.patch);
    await batch.commit();
  }
  console.log('applied', updates.length);
} else {
  console.log('DRY-RUN — thêm --apply để ghi');
}
process.exit(0);
