#!/usr/bin/env node
/**
 * Áp cấu trúc phân loại mall từ reports/mall_variants.json (sinh bởi scripts/fetch_mall_variants.py).
 * Nguyên tắc: CHỈ hiện option có giá đối chiếu được với listing Lotteon; option không có nguồn -> isAvailable=false.
 * KHÔNG xoá option (giữ id cho giỏ cũ).
 *   env -u PYTHONPATH /usr/bin/python3 scripts/fetch_mall_variants.py
 *   node scripts/sync_mall_options.mjs [--apply]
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

const data = JSON.parse(fs.readFileSync('reports/mall_variants.json', 'utf8'));
let viDict = {};
try { viDict = JSON.parse(fs.readFileSync('reports/options_vi.json', 'utf8')); } catch {}
const viOf = (ko) => viDict[ko] || ko;

// fallback: SP không trả optionMappingInfo -> lấy giá đã verify từ price_cache (mall:<url>)
const cacheSnap = await db.collection('price_cache').get();
const priceByUrl = new Map();
cacheSnap.forEach((d) => {
  const v = d.data();
  const k = String(v.key || '');
  if (k.startsWith('mall:') && Number(v.priceKrw) > 0) priceByUrl.set(k.slice(5), Number(v.priceKrw));
});

let changed = 0, skipped = 0, unverified = 0;
const updates = [];

for (const [fid, rec] of Object.entries(data)) {
  let variants = (rec.variants || []).filter((v) => Number(v.price) > 0);
  if (!variants.length && !rec.error && rec.url && priceByUrl.has(rec.url)) {
    variants = [{ price: priceByUrl.get(rec.url), status: 'SALE' }];
  }
  if (rec.error || !variants.length) { skipped++; console.log(`${fid} | bỏ qua (${rec.error || 'no price'})`); continue; }

  const doc = await db.collection('products').doc(fid).get();
  if (!doc.exists) continue;
  const p = doc.data();
  if (p.status === 'archived' || p.isActive === false) continue;
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => ({ ...o }));
  if (!options.length) continue;

  const colorList = (rec.optionLists || []).find((l) => (l.options || []).length > 1);
  const allOpts = (colorList?.options || []).filter((o) => o.label);
  const labels = [...allOpts.filter((o) => !o.disabled).map((o) => o.label), ...allOpts.filter((o) => o.disabled).map((o) => o.label)];
  const price = Number(variants[0].price);
  const now = new Date().toISOString();
  const next = options.map((o) => ({ ...o }));

  if (labels.length > 1) {
    // listing nhiều màu: gán màu thật, giá đã verify
    next.forEach((o, i) => {
      if (i < labels.length) {
        o.name_kr = labels[i];
        o.name = viOf(labels[i]); o.name_vi = viOf(labels[i]);
        o.price_krw = price; o.price_vnd = vndFor(price);
        o.isAvailable = true; o.isSoldOut = false; o.is_sold_out = false;
        o.priceSource = 'lotteon'; o.priceVerifiedAt = now;
        delete o.hiddenReason;
      } else {
        o.isAvailable = false; o.hiddenReason = 'not_on_lotteon';
      }
    });
  } else {
    // 1 sản phẩm đơn: giữ option khớp giá nhất, ẩn phần còn lại
    let keep = 0, best = Infinity;
    next.forEach((o, i) => {
      const diff = Math.abs(Number(o.price_krw) - price) / Math.max(price, 1);
      if (diff < best) { best = diff; keep = i; }
    });
    if (best > 0.25) keep = 0;
    next.forEach((o, i) => {
      if (i === keep) {
        o.isAvailable = true; o.isSoldOut = false; o.is_sold_out = false;
        o.price_krw = price; o.price_vnd = vndFor(price);
        o.priceSource = 'lotteon'; o.priceVerifiedAt = now;
        delete o.hiddenReason;
      } else {
        o.isAvailable = false; o.hiddenReason = 'not_on_lotteon';
      }
    });
  }

  const visible = next.filter((o) => o.isAvailable !== false);
  if (!visible.length) { unverified++; console.log(`${fid} | CẢNH BÁO: 0 option verify được`); }
  const baseKrw = Math.min(...visible.map((o) => Number(o.price_krw)).filter((x) => x > 0));
  const patch = { options: next, optionsSyncedAt: now };
  if (Number.isFinite(baseKrw)) {
    Object.assign(patch, { foreignPrice: baseKrw, price: baseKrw, salePrice: baseKrw, priceVnd: vndFor(baseKrw), appliedKrwRate: rate });
  }
  if (JSON.stringify(p.options || []) !== JSON.stringify(next) || Number(p.foreignPrice) !== baseKrw) {
    changed++;
    updates.push({ id: fid, patch });
    console.log(`${fid} | ${(p.name_kr || '').slice(0, 24)} | hiện ${visible.length}/${next.length} | base ${p.foreignPrice} -> ${baseKrw} | ${visible.map((o) => o.name + ':' + o.price_krw).join(', ').slice(0, 70)}`);
  }
}

console.log(`\nthay đổi ${changed} | bỏ qua ${skipped} | 0 option ${unverified}`);
if (APPLY) {
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + 400)) batch.update(db.collection('products').doc(u.id), u.patch);
    await batch.commit();
  }
  console.log('applied', updates.length);
} else console.log('DRY-RUN — thêm --apply để ghi');
process.exit(0);
