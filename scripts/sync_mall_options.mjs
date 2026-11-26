#!/usr/bin/env node
/**
 * Đồng bộ cấu trúc phân loại mall theo listing Lotteon thật.
 * - Lấy optionList + optionMappingInfo từ pbf.lotteon.com (giá từng option).
 * - Option không tồn tại trên listing -> isAvailable=false, hiddenReason='not_on_lotteon' (KHÔNG xoá, giữ id cho giỏ cũ).
 * - Listing nhiều màu: gán tên màu thật vào các option hiện có (theo thứ tự), giá = displayPrc.
 * - Listing 1 sản phẩm đơn: giữ option khớp giá nhất, ẩn phần còn lại.
 *   node scripts/sync_mall_options.mjs [--apply] [--only=HE0000000028]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const APPLY = process.argv.includes('--apply');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];

const require = createRequire(path.resolve('functions/package.json'));
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json', 'utf8'))) });
const db = admin.firestore();

const ratesDoc = await db.collection('system_config').doc('rates').get();
const rates = ratesDoc.exists ? ratesDoc.data() : {};
const rate = Number(rates?.KRW?.rate) || 19.5;
const fee = Number(rates?.serviceFeePercent ?? 5);
const vndFor = (k) => Math.round((Number(k) * rate * (1 + fee / 100)) / 1000) * 1000;

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function get(url, ref) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9', Accept: 'application/json,text/html', ...(ref ? { Referer: ref } : {}) },
  });
  return r;
}

const manifest = JSON.parse(fs.readFileSync('server/catalog-150.json', 'utf8'));
const targets = manifest.filter((x) => x.source === 'mall' && x.url && x.firestoreId && (!ONLY || x.firestoreId === ONLY));

let changed = 0;
const updates = [];
for (const m of targets) {
  const pd = (m.url.match(/product\/([A-Z]{2}\d+)/) || [])[1];
  if (!pd) continue;
  const html = await (await get(m.url)).text();
  const sitm = (html.match(/"sitmNo":"([^"]+)"/) || [])[1];
  if (!sitm) { console.log(`${m.firestoreId} | không lấy được sitmNo`); continue; }
  const api = `https://pbf.lotteon.com/product/v2/detail/option/mapping/${pd}/${sitm}?trNo=LE10002&trGrpCd=LE&pdNo=${pd}`;
  let d;
  try { d = await (await get(api, m.url)).json(); } catch { console.log(`${m.firestoreId} | API lỗi`); continue; }
  const oi = d?.data?.optionInfo || {};
  const lists = oi.optionList || [];
  const map = oi.optionMappingInfo || {};
  const variants = Object.entries(map).map(([k, v]) => ({ label: k.split(/^\d+/).pop().replace(/^\d+\s*/, '').trim() || k, price: Number(v.displayPrc) || null, status: v.sitmNoSlStatCd }));
  const colorList = lists.find((l) => (l.options || []).length > 1);
  const allOpts = (colorList?.options || []).filter((o) => o.label);
  // ưu tiên màu còn hàng (disabled=false) lên trước
  const labels = [...allOpts.filter((o) => !o.disabled).map((o) => o.label), ...allOpts.filter((o) => o.disabled).map((o) => o.label)];

  const doc = await db.collection('products').doc(m.firestoreId).get();
  if (!doc.exists) continue;
  const p = doc.data();
  if (p.status === 'archived' || p.isActive === false) continue;
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => ({ ...o }));
  if (!options.length) { console.log(`${m.firestoreId} | không có option`); continue; }

  const livePrice = Number(m.livePriceKrw) || null;
  let next = options.map((o) => ({ ...o }));
  if (labels.length > 1) {
    // listing nhiều màu: gán màu thật cho các option hiện có, ẩn phần dư
    const usable = labels.slice(0, options.length);
    next.forEach((o, i) => {
      if (i < usable.length) {
        o.name = usable[i];
        o.name_vi = usable[i];
        o.name_kr = usable[i];
        o.isAvailable = true;
        delete o.hiddenReason;
      } else {
        o.isAvailable = false;
        o.hiddenReason = 'not_on_lotteon';
      }
    });
  } else {
    // 1 sản phẩm đơn: giữ option khớp giá nhất (hoặc option đầu), ẩn còn lại
    const price = variants[0]?.price || livePrice || null;
    let keep = 0, best = Infinity;
    if (price) {
      next.forEach((o, i) => {
        const diff = Math.abs(Number(o.price_krw) - price) / Math.max(price, 1);
        if (diff < best) { best = diff; keep = i; }
      });
      if (best > 0.2) keep = 0;
    }
    next.forEach((o, i) => {
      if (i === keep) {
        o.isAvailable = true;
        delete o.hiddenReason;
        if (price) { o.price_krw = price; o.price_vnd = vndFor(price); }
      } else {
        o.isAvailable = false;
        o.hiddenReason = 'not_on_lotteon';
      }
    });
  }

  const visible = next.filter((o) => o.isAvailable !== false);
  const baseKrw = Math.min(...visible.map((o) => Number(o.price_krw)).filter((x) => x > 0));
  const patch = { options: next, optionsSyncedAt: new Date().toISOString() };
  if (Number.isFinite(baseKrw)) {
    patch.foreignPrice = baseKrw;
    patch.price = baseKrw;
    patch.salePrice = baseKrw;
    patch.priceVnd = vndFor(baseKrw);
    patch.appliedKrwRate = rate;
  }
  const before = JSON.stringify(p.options || []);
  if (before !== JSON.stringify(next)) {
    changed++;
    updates.push({ id: m.firestoreId, patch });
    console.log(`${m.firestoreId} | ${(p.name_kr || '').slice(0, 26)} | giữ ${visible.length}/${next.length} | base ${p.foreignPrice} -> ${baseKrw} | ${visible.map((o) => o.name + ':' + o.price_krw).join(', ').slice(0, 80)}`);
  } else {
    console.log(`${m.firestoreId} | không đổi`);
  }
}
console.log(`\n${targets.length} SP, thay đổi ${changed}`);
if (APPLY) {
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + 400)) batch.update(db.collection('products').doc(u.id), u.patch);
    await batch.commit();
  }
  console.log('applied', updates.length);
} else console.log('DRY-RUN — thêm --apply để ghi');
process.exit(0);
