// Live price client — Gate 1 (product detail).
// Dev: gọi thẳng price-api qua tunnel. Production: gọi same-origin /api/price (Vercel proxy).
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

const CFG_TTL_MS = 5 * 60 * 1000;
const MANIFEST_TTL_MS = 60 * 60 * 1000;
const BATCH_TTL_MS = 60 * 1000;

let cfgCache = { data: null, at: 0 };
let manifestCache = { data: null, at: 0 };
let batchCache = { data: null, at: 0 };

// Production luôn đi qua proxy same-origin /api/price. Chỉ dev local mới đọc
// Firestore để lấy tunnel URL. Trước đây getDoc(system_config/priceApi) treo ở
// client khiến mọi PDP kẹt "Đang kiểm tra giá…" rồi "Tạm khóa giá" dù price-api
// vẫn sống, vì fetch /api/price không bao giờ được gọi.
const IS_LOCAL_HOST = typeof window !== 'undefined'
  && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const PROD_CONFIG = { baseUrl: '/api/price', enabled: true };

async function getConfig() {
  if (!IS_LOCAL_HOST) return PROD_CONFIG;
  if (cfgCache.data && Date.now() - cfgCache.at < CFG_TTL_MS) return cfgCache.data;
  const snap = await Promise.race([
    getDoc(doc(db, 'system_config', 'priceApi')),
    new Promise((_, reject) => setTimeout(() => reject(new Error('price_config_timeout')), 6000)),
  ]);
  if (!snap.exists()) throw new Error('price_api_not_configured');
  const data = snap.data();
  if (!data?.baseUrl) throw new Error('price_api_not_configured');
  cfgCache = { data, at: Date.now() };
  return data;
}

// Production dùng proxy cùng origin để không lộ key/URL tunnel và không vướng CSP.
function endpoint(cfg) {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return { base: `${window.location.origin}/api/price`, key: null };
    }
  }
  return { base: cfg.baseUrl, key: cfg.apiKey || '' };
}

async function apiGet(path) {
  const cfg = await getConfig();
  if (cfg.enabled === false) throw new Error('price_api_disabled');
  const ep = endpoint(cfg);
  const headers = ep.key ? { 'x-api-key': ep.key } : {};
  const res = await fetch(`${ep.base}${path}`, { headers, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`price_api_http_${res.status}`);
  return res.json();
}

export async function getManifestEntry(product) {
  const id = product?.goodsNo || product?.id;
  if (!id) return null;
  try {
    if (!manifestCache.data || Date.now() - manifestCache.at > MANIFEST_TTL_MS) {
      const d = await apiGet('/manifest');
      manifestCache = { data: Array.isArray(d?.items) ? d.items : [], at: Date.now() };
    }
    const hit = manifestCache.data.find((x) => String(x.firestoreId) === String(id)) || null;
    if (hit) return hit;
  } catch {
    // price-api/tunnel chết: SKU A0... vẫn coi là nguồn OY để đọc mirror Firestore.
  }
  return String(id).startsWith('A0') ? { firestoreId: id, source: 'oy', goodsNo: id } : null;
}

/**
 * Danh sách goodsNo nên thử cho 1 sản phẩm OY.
 * Thứ tự: offer còn hàng (priority nhỏ trước) → goodsNo hiện tại → offer cũ.
 * OY xoay promo/đổi goodsNo liên tục nên 1 sản phẩm có thể có nhiều listing.
 */
function oyCandidates(product, entry) {
  const list = [];
  const push = (g) => {
    const v = g ? String(g) : '';
    if (v && !list.includes(v)) list.push(v);
  };
  const offers = Array.isArray(product?.offers)
    ? [...product.offers].sort((a, b) => (a?.priority ?? 9) - (b?.priority ?? 9))
    : [];
  for (const o of offers) if (o?.inStock !== false) push(o.goodsNo);
  push(entry?.goodsNo);
  for (const o of offers) push(o?.goodsNo);
  return list.slice(0, 3);
}

/**
 * @returns {Promise<{ok:boolean, won?:number, originWon?:number, soldOut?:boolean,
 *   ageSec?:number, error?:string, source?:'api'|'batch'}>}
 */
export async function getLivePrice(product, { force = false, withOptions = false } = {}) {
  const entry = await getManifestEntry(product);
  if (!entry || entry.source === 'none' || (!entry.goodsNo && !entry.url)) {
    return { ok: false, error: 'unmapped' };
  }

  if (entry.source !== 'oy') {
    const key = `mall:${entry.url}`;
    return fetchOne(entry, key, { force, withOptions });
  }

  const goodsNos = oyCandidates(product, entry);
  let last = null;
  for (const goodsNo of goodsNos) {
    const key = `oy:${goodsNo}`;
    const r = await fetchOne({ ...entry, goodsNo }, key, { force, withOptions });
    if (r?.ok && !r.soldOut) return r;
    last = r || last;
  }
  return last || { ok: false, error: 'price_unavailable' };
}

async function fetchOne(entry, key, { force = false, withOptions = false } = {}) {
  if (!force && !withOptions && batchCache.data && Date.now() - batchCache.at < BATCH_TTL_MS) {
    const hit = batchCache.data[key];
    if (hit?.ok) {
      return {
        ok: true,
        won: hit.salePrice ?? hit.priceKrw,
        originWon: hit.originPrice || hit.originPriceKrw || null,
        soldOut: Boolean(hit.soldOut),
        ageSec: hit.ageSec || 0,
        source: 'batch',
      };
    }
  }

  const q = entry.source === 'oy'
    ? `goodsNo=${encodeURIComponent(entry.goodsNo)}`
    : `url=${encodeURIComponent(entry.url)}`;
  try {
    const d = await apiGet(`/price?${q}&options=1${force ? '&force=1' : ''}`);
    if (!d?.ok) {
      const fb = await readPriceMirror(key);
      if (fb) return fb;
      return { ok: false, error: d?.error || 'price_unavailable' };
    }
    return {
      ok: true,
      won: d.salePrice ?? d.priceKrw,
      originWon: d.originPrice || d.originPriceKrw || null,
      soldOut: Boolean(d.soldOut),
      ageSec: d.ageSec || 0,
      options: Array.isArray(d.options) ? d.options : [],
      source: 'api',
    };
  } catch (e) {
    // Dự phòng: price-api/tunnel chết → đọc bản mirror trong Firestore
    const fb = await readPriceMirror(key);
    if (fb) return fb;
    throw e;
  }
}

// Mirror do Mac ghi mỗi lượt sweep: price_cache/{encodeURIComponent(key)}
async function readPriceMirror(key) {
  try {
    const snap = await getDoc(doc(db, 'price_cache', encodeURIComponent(key)));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (!d?.ok) return null;
    return {
      ok: true,
      won: d.salePrice ?? d.priceKrw,
      originWon: d.originPrice ?? d.originPriceKrw ?? null,
      soldOut: Boolean(d.soldOut),
      ageSec: d.updatedAt ? Math.round((Date.now() - Number(d.updatedAt)) / 1000) : null,
      options: Array.isArray(d.options) ? d.options : [],
      source: 'mirror',
    };
  } catch {
    return null;
  }
}

export async function refreshBatch() {
  const d = await apiGet('/prices');
  batchCache = { data: d?.items || {}, at: Date.now() };
  return d;
}

export async function postVerify(items) {
  const cfg = await getConfig();
  if (cfg.enabled === false) throw new Error('price_api_disabled');
  const ep = endpoint(cfg);
  const res = await fetch(`${ep.base}/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(ep.key ? { 'x-api-key': ep.key } : {}) },
    body: JSON.stringify({ items }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`price_api_http_${res.status}`);
  return res.json();
}

export async function postAlert(items) {
  try {
    const cfg = await getConfig();
    if (!cfg?.baseUrl) return false;
    const ep = endpoint(cfg);
    const res = await fetch(`${ep.base}/alert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ep.key ? { 'x-api-key': ep.key } : {}) },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(8000),
    });
    const d = await res.json();
    return Boolean(d?.sent);
  } catch {
    return false;
  }
}
