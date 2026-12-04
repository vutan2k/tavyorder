#!/usr/bin/env node
/**
 * Đồng bộ giá từng phân loại từ OY (mirror price_cache) vào products.options.
 *
 * Chỉ ghi field giá — KHÔNG thêm/xoá option, không sửa tên/ảnh/SEO.
 *   node scripts/sync_options_from_oy.mjs            # dry-run, in diff
 *   node scripts/sync_options_from_oy.mjs --apply    # ghi Firestore (có backup)
 *   node scripts/sync_options_from_oy.mjs --apply --limit=20
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve('functions/package.json'));
const admin = require('firebase-admin');

const APPLY = process.argv.includes('--apply');
const ADD_MISSING = process.argv.includes('--add-missing');
const LIMIT = Number((process.argv.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0);
const REPORTS = path.resolve('reports');

admin.initializeApp({
  credential: admin.credential.cert(JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json', 'utf8'))),
});
const db = admin.firestore();

const ratesDoc = await db.collection('system_config').doc('rates').get();
const rates = ratesDoc.exists ? ratesDoc.data() : {};
const KRW_RATE = Number(rates?.KRW?.rate) || 19.5;
const FEE_PCT = Number(rates?.serviceFeePercent ?? 5);
const vndFor = (krw) => Math.round((Number(krw) * KRW_RATE * (1 + FEE_PCT / 100)) / 1000) * 1000;

const coverRatioPre = (opts, matched) => (opts.length ? matched / opts.length : 0);

const norm = (s) => String(s || '').toLowerCase()
  .replace(/\|\s*올리브영\s*$/, '')
  .replace(/^(?:\[[^\]]{1,24}\]\s*)+/, '')
  .replace(/[\s[\](){}·,_\-/＋+]/g, '');

const manifest = JSON.parse(fs.readFileSync('server/catalog-150.json', 'utf8'));
const manifestSkus = manifest.filter((x) => x.source === 'oy' && x.goodsNo).map((x) => x.goodsNo);

const productsSnap = await db.collection('products').get();
const productSkus = [];
productsSnap.forEach((d) => {
  const v = d.data();
  if (v.goodsNo) productSkus.push(v.goodsNo);
  for (const o of (Array.isArray(v.offers) ? v.offers : [])) if (o?.goodsNo) productSkus.push(o.goodsNo);
});
const oySkus = [...new Set([...manifestSkus, ...productSkus])];

// đọc mirror theo lô 300
const cacheRef = db.collection('price_cache');
const live = new Map();
for (let i = 0; i < oySkus.length; i += 300) {
  const chunk = oySkus.slice(i, i + 300);
  const snap = await db.getAll(...chunk.map((g) => cacheRef.doc(encodeURIComponent(`oy:${g}`))));
  for (const d of snap) {
    if (!d.exists) continue;
    const v = d.data();
    if (!Array.isArray(v.options) || !v.options.length) continue;
    live.set(v.key.replace(/^oy:/, ''), { options: v.options, salePrice: v.salePrice, originPrice: v.originPrice });
  }
}
console.log(`mirror: ${live.size}/${oySkus.length} SKU có options`);

const targets = [];
productsSnap.forEach((d) => {
  const v = d.data();
  if (!v.goodsNo || !live.has(v.goodsNo)) return;
  const opts = Array.isArray(v.options) ? v.options : [];
  if (!opts.length) return;
  targets.push({ id: d.id, data: v, opts });
});
console.log(`products: ${targets.length} SKU có options để đối chiếu`);

const samples = [];
const addedSamples = [];
const stats = { sku: 0, optTotal: 0, byName: 0, byFuzzy: 0, byPrice: 0, unmatched: 0, changed: 0, soldOutChanged: 0 };
const mismatches = [];
const updates = [];

for (const t of targets) {
  const liveDoc = live.get(t.data.goodsNo) || {};
  const liveOpts = (liveDoc.options || []).filter((o) => o && o.p > 0);
  const used = new Set();
  const next = t.opts.map((o) => ({ ...o }));
  const before = t.opts.map((o) => [Number(o.price_krw), Number(o.price_vnd), Boolean(o.is_sold_out), Boolean(o.live_missing), o.match_type || null]);
  let matchedHere = 0;
  const liveByNo = new Map();
  liveOpts.forEach((x, idx) => {
    const no = String(x?.o || '').trim();
    if (no) liveByNo.set(no, idx);
  });
  const sameCount = liveOpts.length === next.length;

  for (let i = 0; i < next.length; i++) {
    const o = next[i];
    const dbName = norm(o.name_kr || o.name || o.name_vi);
    let m = null;
    let how = null;

    // 1) optionNumber trước — tên Hàn đổi theo từng đợt 기획 nhưng số phân loại giữ nguyên
    const prevNo = String(o.live_option_no || '').trim();
    if (prevNo && liveByNo.has(prevNo) && !used.has(liveByNo.get(prevNo))) {
      m = liveOpts[liveByNo.get(prevNo)];
      how = 'option_no';
    }
    // 2) khớp tên chính xác
    if (!m && dbName) {
      const byName = liveOpts.find((x, idx) => !used.has(idx) && norm(x.n) === dbName);
      if (byName) { m = byName; how = 'name'; }
    }
    // 3) fuzzy chỉ khi tên đủ dài và tương đồng >= 50% — tránh ghép bừa
    if (!m && dbName.length >= 4) {
      const fuzzy = liveOpts.find((x, idx) => {
        if (used.has(idx)) return false;
        const a = norm(x.n);
        if (a.length < 4) return false;
        const ratio = Math.min(a.length, dbName.length) / Math.max(a.length, dbName.length);
        return ratio >= 0.5 && (a.includes(dbName) || dbName.includes(a));
      });
      if (fuzzy) { m = fuzzy; how = 'fuzzy'; }
    }
    // 4) cùng số phân loại → ghép theo thứ tự (sortSeq của OY ổn định)
    if (!m && sameCount && !used.has(i)) { m = liveOpts[i]; how = 'index'; }

    if (!m) {
      // Không map được → ẩn phân loại (không bán được vì không có giá kiểm chứng),
      // nhưng KHÔNG gán hết hàng: trước đây gán true khiến web báo "hết hàng" sai.
      stats.unmatched++;
      o.is_sold_out = false;
      o.isSoldOut = false;
      o.live_missing = true;
      o.isAvailable = false;
      o.unavailableReason = 'unmapped';
      continue;
    }
    used.add(liveOpts.indexOf(m));
    matchedHere++;
    if (how === 'fuzzy' && samples.length < 12) samples.push([t.data.goodsNo, (o.name_kr || '').slice(0, 45), m.n.slice(0, 45), m.p]);
    if (how === 'name' || how === 'option_no') stats.byName++;
    else if (how === 'fuzzy') stats.byFuzzy++;
    else stats.byPrice++;

    const patch = {
      price_krw: Number(m.p),
      price_vnd: vndFor(m.p),
      origin_price_krw: Number(m.op) || Number(o.origin_price_krw) || null,
      is_sold_out: Boolean(m.s),
      isSoldOut: Boolean(m.s),
      isAvailable: true,
      live_option_no: String(m.o || ''),
      match_type: how,
      live_missing: false,
      synced_at: new Date().toISOString(),
    };
    delete o.unavailableReason;
    if (Number(o.price_vnd) !== patch.price_vnd) stats.vndChanged = (stats.vndChanged || 0) + 1;
    const priceChanged = Number(o.price_krw) !== patch.price_krw;
    const soldChanged = Boolean(o.is_sold_out) !== patch.is_sold_out;
    if (priceChanged) stats.changed++;
    if (soldChanged) stats.soldOutChanged++;
    Object.assign(o, patch);
  }

  // Thêm phân loại có trên OY nhưng catalog chưa có (chỉ khi --add-missing)
  if (ADD_MISSING && coverRatioPre(next, matchedHere) < 1) {
    const dbNames = new Set(next.map((o) => norm(o.name_kr || o.name || o.name_vi)));
    for (const x of liveOpts) {
      if (next.length >= 80) break;
      const n = norm(x.n);
      if (!n || dbNames.has(n)) continue;
      next.push({
        id: `opt_${t.data.goodsNo}_oy_${x.o || n.slice(0, 8)}`,
        name: x.n,
        name_vi: x.n,
        name_kr: x.n,
        price_krw: Number(x.p),
        price_vnd: vndFor(x.p),
        origin_price_krw: Number(x.op) || null,
        isSoldOut: Boolean(x.s),
        is_sold_out: Boolean(x.s),
        imageUrl: (next[0] && next[0].imageUrl) || `/products/${t.data.goodsNo}.jpg`,
        image_url: (next[0] && (next[0].image_url || next[0].imageUrl)) || `/products/${t.data.goodsNo}.jpg`,
        live_option_no: String(x.o || ''),
        match_type: 'added_from_oy',
        synced_at: new Date().toISOString(),
        added_from_oy: true,
      });
      dbNames.add(n);
      if (addedSamples.length < 8) addedSamples.push([t.data.goodsNo, x.n.slice(0, 40), x.p, Boolean(x.s)]);
    }
  }

  const coverRatio = next.length ? matchedHere / next.length : 0;
  // Không còn gán is_sold_out=true cho phân loại thiếu nguồn (gây báo hết hàng sai).
  // coverRatio chỉ dùng để thống kê.
  void coverRatio;

  stats.sku++;
  stats.optTotal += next.length;
  if (!matchedHere) { stats.unmatched += next.length; mismatches.push([t.data.goodsNo, next.length, 0, (next[0]?.name_kr || '').slice(0, 60), liveOpts[0]?.n?.slice(0, 60) || '']); }
  else if (matchedHere < next.length) mismatches.push([t.data.goodsNo, next.length, matchedHere, (next[0]?.name_kr || '').slice(0, 60), liveOpts[0]?.n?.slice(0, 60) || '']);
  const dirty = next.some((o, i) => {
    const b = before[i] || [];
    return Number(o.price_krw) !== b[0] || Number(o.price_vnd) !== b[1] || Boolean(o.is_sold_out) !== b[2]
      || Boolean(o.live_missing) !== b[3] || (o.match_type || null) !== b[4];
  });
  if (dirty) stats.skusDirty = (stats.skusDirty || 0) + 1;
  // giá cấp sản phẩm (list/card/giỏ đọc field này) = giá thấp nhất đang bán, đúng như OY hiển thị
  const avail = next.filter((o) => !o.is_sold_out && Number(o.price_krw) > 0);
  const baseOpt = (avail.length ? avail : next).reduce((a, b) => (Number(a.price_krw) <= Number(b.price_krw) ? a : b), { price_krw: Number(liveDoc.salePrice) || 0, origin_price_krw: Number(liveDoc.originPrice) || 0 });
  const base = {
    foreignPrice: Number(liveDoc.salePrice) || Number(baseOpt.price_krw) || 0,
    price: Number(liveDoc.salePrice) || Number(baseOpt.price_krw) || 0,
    salePrice: Number(liveDoc.salePrice) || Number(baseOpt.price_krw) || 0,
    originPrice: Math.max(Number(liveDoc.originPrice) || 0, Number(baseOpt.origin_price_krw) || 0, Number(liveDoc.salePrice) || 0),
    originalPrice: Math.max(Number(liveDoc.originPrice) || 0, Number(baseOpt.origin_price_krw) || 0, Number(liveDoc.salePrice) || 0),
    originalPriceWon: Math.max(Number(liveDoc.originPrice) || 0, Number(baseOpt.origin_price_krw) || 0, Number(liveDoc.salePrice) || 0),
    priceVnd: vndFor(Number(liveDoc.salePrice) || Number(baseOpt.price_krw) || 0),
    originalPriceVnd: vndFor(Math.max(Number(liveDoc.originPrice) || 0, Number(baseOpt.origin_price_krw) || 0, Number(liveDoc.salePrice) || 0)),
    appliedKrwRate: KRW_RATE,
  };
  const baseDirty = ['foreignPrice', 'priceVnd', 'originalPriceVnd', 'originPrice'].some((k) => Number(t.data[k] || 0) !== Number(base[k] || 0));
  if (baseDirty) stats.baseDirty = (stats.baseDirty || 0) + 1;

  updates.push({ id: t.id, goodsNo: t.data.goodsNo, options: next, matched: matchedHere, total: next.length, dirty: dirty || baseDirty, base });
}

console.log(JSON.stringify(stats, null, 0));
const hist = { full: 0, high: 0, low: 0, none: 0 };
for (const u of updates) {
  const r = u.total ? u.matched / u.total : 0;
  if (r === 1) hist.full++; else if (r >= 0.5) hist.high++; else if (r > 0) hist.low++; else hist.none++;
}
console.log('coverage histogram:', JSON.stringify(hist));
console.log('added samples:', JSON.stringify(addedSamples));
console.log('fuzzy samples:', JSON.stringify(samples));
console.log(`SKU lệch một phần: ${mismatches.length}`);
fs.mkdirSync(REPORTS, { recursive: true });
fs.writeFileSync(path.join(REPORTS, 'option_mismatch.csv'), 'goodsNo,dbOptions,matched,dbSample,liveSample\n' + mismatches.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));

if (!APPLY) {
  console.log('DRY-RUN — thêm --apply để ghi');
  process.exit(0);
}

const pending = updates.filter((u) => u.dirty);
console.log(`cần ghi: ${pending.length} SKU (bỏ qua ${updates.length - pending.length} không đổi)`);
const toWrite = LIMIT ? pending.slice(0, LIMIT) : pending;

if (pending.length) {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(REPORTS, `products_backup_${ts}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(productsSnap.docs.map((d) => ({ id: d.id, ...d.data() })), null, 0));
  console.log('backup:', backupFile);
}
// giữ tối đa 10 bản backup
try {
  const olds = fs.readdirSync(REPORTS).filter((f) => /^products_backup_.*\.json$/.test(f)).sort();
  for (const f of olds.slice(0, Math.max(0, olds.length - 10))) fs.unlinkSync(path.join(REPORTS, f));
} catch {}

let written = 0;
for (let i = 0; i < toWrite.length; i += 400) {
  const batch = db.batch();
  for (const u of toWrite.slice(i, i + 400)) batch.update(db.collection('products').doc(u.id), { options: u.options, ...(u.base || {}), optionsSyncedAt: new Date().toISOString() });
  await batch.commit();
  written += Math.min(400, toWrite.length - i);
}
console.log(`applied ${written} products`);
process.exit(0);
