/**
 * Đồng bộ giá vừa cào được vào `products` (giá list/card/giỏ đọc field cấp sản phẩm).
 * Gọi ngay sau mỗi lần refresh giá OY, không chờ job 30 phút.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const SA_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS
  || path.join(os.homedir(), '.tavy_secrets/tavyorder-b468df3c9f69.json');

let db = null;
let initFailed = false;
const lastSync = new Map();     // goodsNo -> ts
const lastSeen = new Map();     // goodsNo -> hash giá, tránh ghi lặp
let queue = Promise.resolve();

export const normOpt = (s) => String(s || '').toLowerCase()
  .replace(/\|\s*oliveyoung\s*$/, '')
  .replace(/\|\s*올리브영\s*$/, '')
  .replace(/^(?:\[[^\]]{1,24}\]\s*)+/, '')
  .replace(/[\s[\](){}·,_\-/＋+]/g, '');

function init() {
  if (db || initFailed) return db;
  try {
    if (!fs.existsSync(SA_PATH)) throw new Error(`missing_sa:${SA_PATH}`);
    const require = createRequire(path.join(ROOT, 'functions', 'package.json'));
    const admin = require('firebase-admin');
    if (!admin.apps.length) {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(SA_PATH, 'utf8'))) });
    }
    db = admin.firestore();
    console.log('[catalog-sync] firestore ready');
  } catch (e) {
    initFailed = true;
    console.warn('[catalog-sync] disabled:', String(e.message || e).slice(0, 160));
  }
  return db;
}

let ratesCache = { at: 0, rate: 19.5, fee: 5 };
async function getRates(store) {
  if (Date.now() - ratesCache.at < 3600_000) return ratesCache;
  try {
    const d = await store.collection('system_config').doc('rates').get();
    const r = d.exists ? d.data() : {};
    ratesCache = {
      at: Date.now(),
      rate: Number(r?.KRW?.rate) || 19.5,
      fee: Number(r?.serviceFeePercent ?? 5),
    };
  } catch { ratesCache.at = Date.now(); }
  return ratesCache;
}

const vndFor = (krw, rates) => Math.round((Number(krw) * rates.rate * (1 + rates.fee / 100)) / 1000) * 1000;

export function mapOptions(dbOptions, liveOptions) {
  const used = new Set();
  let matched = 0;
  const opts = dbOptions.map((o) => ({ ...o }));
  const liveByNo = new Map();
  liveOptions.forEach((x, idx) => {
    const no = String(x?.o || '').trim();
    if (no) liveByNo.set(no, idx);
  });
  const sameCount = liveOptions.length === opts.length;

  opts.forEach((o, idx) => {
    const key = normOpt(o.name_kr || o.name || o.name_vi);
    let hit = null;
    let how = null;

    // 1) optionNumber là khoá ổn định nhất (tên Hàn đổi liên tục theo đợt 기획)
    const prevNo = String(o.live_option_no || '').trim();
    if (prevNo && liveByNo.has(prevNo) && !used.has(liveByNo.get(prevNo))) {
      hit = liveOptions[liveByNo.get(prevNo)];
      how = 'option_no';
    }
    // 2) khớp tên chính xác
    if (!hit && key) {
      const i = liveOptions.findIndex((x, j) => !used.has(j) && normOpt(x.n) === key);
      if (i >= 0) { hit = liveOptions[i]; how = 'name'; }
    }
    // 3) fuzzy theo tên
    if (!hit && key.length >= 4) {
      const i = liveOptions.findIndex((x, j) => {
        if (used.has(j)) return false;
        const a = normOpt(x.n);
        if (a.length < 4) return false;
        const ratio = Math.min(a.length, key.length) / Math.max(a.length, key.length);
        return ratio >= 0.5 && (a.includes(key) || key.includes(a));
      });
      if (i >= 0) { hit = liveOptions[i]; how = 'fuzzy'; }
    }
    // 4) cùng số phân loại → ghép theo thứ tự (OY giữ sortSeq ổn định)
    if (!hit && sameCount && !used.has(idx)) {
      hit = liveOptions[idx];
      how = 'index';
    }

    if (!hit) {
      // Không map được KHÔNG có nghĩa là hết hàng: đánh dấu thiếu nguồn để UI ẩn,
      // tuyệt đối không gán is_sold_out=true (đã gây báo "hết hàng" sai trước đây).
      o.live_missing = true;
      o.is_sold_out = false;
      o.isSoldOut = false;
      o.isAvailable = false;
      o.unavailableReason = 'unmapped';
      return;
    }

    used.add(liveOptions.indexOf(hit));
    matched++;
    o.price_krw = Number(hit.p);
    o.origin_price_krw = Number(hit.op) || o.origin_price_krw || null;
    o.is_sold_out = Boolean(hit.s);
    o.isSoldOut = Boolean(hit.s);
    o.price_vnd = vndFor(hit.p, ratesGlobal);
    o.live_option_no = String(hit.o || '');
    o.match_type = how;
    o.live_missing = false;
    o.isAvailable = true;
    delete o.unavailableReason;
    o.synced_at = new Date().toISOString();
  });

  // Bổ sung phân loại mới chỉ có trên live (DB chưa từng có) — nếu bỏ qua, web thiếu
  // option mới và khách không mua được. Tên Hàn giữ nguyên làm fallback hiển thị.
  for (let idx = 0; idx < liveOptions.length; idx++) {
    if (used.has(idx)) continue;
    const x = liveOptions[idx] || {};
    const no = String(x.o || '').trim();
    // Option cũ từng bị đánh dấu missing nhưng nay OY dùng lại đúng optionNumber
    // (OY hay đánh số lại toàn bộ) → hồi sinh tại chỗ thay vì tạo bản trùng số.
    const stale = opts.find((o) => o.live_missing && no && String(o.live_option_no || '').trim() === no);
    if (stale) {
      stale.price_krw = Number(x.p);
      stale.origin_price_krw = Number(x.op) || stale.origin_price_krw || null;
      stale.price_vnd = vndFor(x.p, ratesGlobal);
      stale.is_sold_out = Boolean(x.s);
      stale.isSoldOut = Boolean(x.s);
      stale.isAvailable = true;
      stale.live_missing = false;
      stale.match_type = 'remap';
      stale.synced_at = new Date().toISOString();
      delete stale.unavailableReason;
      used.add(idx);
      matched++;
      continue;
    }
    if (no && opts.some((o) => !o.live_missing && String(o.live_option_no || '').trim() === no)) continue;
    const nm = String(x.n || '').trim();
    opts.push({
      name_kr: nm,
      name: nm,
      name_vi: nm,
      price_krw: Number(x.p),
      origin_price_krw: Number(x.op) || null,
      price_vnd: vndFor(x.p, ratesGlobal),
      is_sold_out: Boolean(x.s),
      isSoldOut: Boolean(x.s),
      isAvailable: true,
      live_option_no: no,
      match_type: 'new',
      live_missing: false,
      synced_at: new Date().toISOString(),
    });
    matched++;
  }

  return { options: opts, matched };
}

let ratesGlobal = { rate: 19.5, fee: 5 };

export async function syncProductFromLive(key, data) {
  if (!key?.startsWith('oy:') || !data?.ok || !Array.isArray(data.options) || !data.options.length) return false;
  const goodsNo = key.slice(3);
  if (Date.now() - (lastSync.get(goodsNo) || 0) < 60_000) return false;
  lastSync.set(goodsNo, Date.now());

  queue = queue.then(async () => {
    const store = init();
    if (!store) return false;
    const rates = await getRates(store);
    ratesGlobal = rates;

    const ref = store.collection('products').doc(goodsNo);
    let snap = await ref.get();
    // Sản phẩm có thể đã đổi goodsNo sang listing mới (offers). Tìm theo field goodsNo trước.
    if (!snap.exists) {
      const byGoods = await store.collection('products').where('goodsNo', '==', goodsNo).limit(1).get();
      if (!byGoods.empty) snap = await byGoods.docs[0].ref.get();
    }
    const p = snap.exists ? snap.data() : null;
    if (!p) return false;
    // Chỉ đồng bộ từ listing đang là active; offer cũ không được ghi đè trạng thái.
    if (p.goodsNo && String(p.goodsNo) !== String(goodsNo)) return false;
    if (p.status === 'archived' || p.isActive === false) return false;

    const liveOpts = data.options.filter((o) => o && o.p > 0);
    const { options } = mapOptions(Array.isArray(p.options) ? p.options : [], liveOpts);

    const sale = Number(data.salePrice) || Math.min(...liveOpts.map((o) => o.p));
    const originRaw = Math.max(Number(data.originPrice) || 0, sale);
    const base = {
      foreignPrice: sale,
      price: sale,
      salePrice: sale,
      originPrice: originRaw,
      originalPrice: originRaw,
      originalPriceWon: originRaw,
      priceVnd: vndFor(sale, rates),
      originalPriceVnd: vndFor(originRaw, rates),
      appliedKrwRate: rates.rate,
    };

    const sig = JSON.stringify([base.foreignPrice, base.priceVnd, base.originalPriceVnd, options.map((o) => [o.price_krw, o.is_sold_out, o.live_missing ? 1 : 0])]);
    if (lastSeen.get(goodsNo) === sig) return false;
    lastSeen.set(goodsNo, sig);

    const patch = {};
    for (const [k, v] of Object.entries(base)) if (Number(p[k] || 0) !== Number(v)) patch[k] = v;
    if (JSON.stringify(p.options || []) !== JSON.stringify(options)) patch.options = options;

    // Tự động đồng bộ ảnh đại diện từ live OY nếu có ảnh mới
    if (data.imageUrl && typeof data.imageUrl === 'string') {
      const liveImg = data.imageUrl.trim();
      const currImg = String(p.productImage || '').trim();
      if (liveImg && liveImg !== currImg) {
        patch.productImage = liveImg;
        // Cập nhật ảnh đầu tiên trong mảng images nếu có
        if (Array.isArray(p.images) && p.images.length > 0) {
          const newImages = [...p.images];
          newImages[0] = liveImg;
          patch.images = newImages;
        } else {
          patch.images = [liveImg];
        }
        console.log(`[catalog-sync] updated image for ${goodsNo}: ${liveImg}`);
      }
    }

    // Đồng bộ tồn kho cấp sản phẩm theo live: mọi phân loại hết hàng → out_of_stock,
    // còn ít nhất một phân loại mua được → available. Chỉ đổi giữa 2 trạng thái này,
    // không đụng archived/draft.
    const liveAllSold = options.length > 0
      ? options.every((o) => o.is_sold_out)
      : Boolean(data.soldOut);
    if (p.status === 'available' || p.status === 'out_of_stock') {
      const nextStatus = liveAllSold ? 'out_of_stock' : 'available';
      if (p.status !== nextStatus) patch.status = nextStatus;
      if (Boolean(p.is_sold_out) !== liveAllSold) patch.is_sold_out = liveAllSold;
      if (Boolean(p.isSoldOut) !== liveAllSold) patch.isSoldOut = liveAllSold;
    }

    if (!Object.keys(patch).length) return false;
    patch.optionsSyncedAt = new Date().toISOString();
    await snap.ref.update(patch);
    console.log(`[catalog-sync] ${goodsNo} -> ${sale} KRW / ${base.priceVnd} VND`);
    return true;
  }).catch((e) => { console.warn('[catalog-sync] failed:', String(e.message || e).slice(0, 160)); return false; });

  return queue;
}

export async function syncMany(items) {
  for (const it of items) await syncProductFromLive(it.key, it.data);
  return true;
}

// Search API chỉ trả giá + soldOut (không có options) → chỉ cập nhật giá/status,
// tuyệt đối không đụng mảng options kẻo mapOptions đánh dấu toàn bộ là missing.
export async function syncPriceOnly(key, data) {
  const goodsNo = key.startsWith('oy:') ? key.slice(3) : key;
  const run = async () => {
    const store = init();
    if (!store) return false;
    const sale = Number(data.salePrice);
    if (!sale || sale <= 0) return false;
    let snap = await store.collection('products').doc(goodsNo).get();
    if (!snap.exists) {
      const byGoods = await store.collection('products').where('goodsNo', '==', goodsNo).limit(1).get();
      if (!byGoods.empty) snap = await byGoods.docs[0].ref.get();
    }
    const p = snap.exists ? snap.data() : null;
    if (!p) return false;
    if (p.goodsNo && String(p.goodsNo) !== String(goodsNo)) return false;
    if (p.status === 'archived' || p.isActive === false) return false;

    const rates = await getRates(store);
    const origin = Math.max(Number(data.originPrice) || 0, sale);
    const base = {
      foreignPrice: sale, price: sale, salePrice: sale,
      originPrice: origin, originalPrice: origin, originalPriceWon: origin,
      priceVnd: vndFor(sale, rates), originalPriceVnd: vndFor(origin, rates),
      appliedKrwRate: rates.rate,
    };
    const patch = {};
    for (const [k, v] of Object.entries(base)) if (Number(p[k] || 0) !== Number(v)) patch[k] = v;

    const sold = Boolean(data.soldOut);
    if (p.status === 'available' || p.status === 'out_of_stock') {
      const nextStatus = sold ? 'out_of_stock' : 'available';
      if (p.status !== nextStatus) patch.status = nextStatus;
      if (Boolean(p.is_sold_out) !== sold) patch.is_sold_out = sold;
      if (Boolean(p.isSoldOut) !== sold) patch.isSoldOut = sold;
    }
    if (!Object.keys(patch).length) return false;
    patch.priceSyncedAt = new Date().toISOString();
    await snap.ref.update(patch);
    return true;
  };
  const queued = queue.then(run).catch((e) => {
    console.warn('[catalog-sync] price-only failed:', String(e.message || e).slice(0, 120));
    return false;
  });
  queue = queued.catch(() => {});
  return queued;
}

// OY báo ngừng bán: khách vẫn thấy giá cũ và đặt được nếu không khoá.
// Đánh dấu out_of_stock + is_sold_out; job archive 12h sẽ chuyển archived sau.
export async function markDiscontinued(goodsNo) {
  const store = init();
  if (!store) return false;
  try {
    const ref = store.collection('products').doc(goodsNo);
    const snap = await ref.get();
    if (!snap.exists) return false;
    const p = snap.data() || {};
    if (p.status === 'archived' || p.isActive === false) return false;
    if (p.status === 'out_of_stock' && (p.is_sold_out || p.isSoldOut)) return false;
    await ref.update({
      status: 'out_of_stock',
      is_sold_out: true,
      isSoldOut: true,
      discontinuedAt: new Date().toISOString(),
    });
    console.log(`[catalog-sync] ${goodsNo} discontinued -> out_of_stock`);
    return true;
  } catch (e) {
    console.warn('[catalog-sync] discontinued failed:', String(e.message || e).slice(0, 120));
    return false;
  }
}
