/**
 * TAVY KOREA — Live Price API (D4, phương án A+C)
 *  - Gate 1 (product detail): đọc cache do price-sync cập nhật, không cào per-view.
 *  - Gate 2 (checkout): /verify luôn cào mới, không cache.
 *
 *   node server/price-api.mjs        # :8787
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fetchOY, fetchMall, oyStats, oyWorkerInfo, closeBrowser, closeOyWorker } from './lib/scrapers.mjs';
import { mirrorPrices } from './lib/mirror.mjs';
import { syncProductFromLive, syncPriceOnly, markDiscontinued } from './lib/catalog-sync.mjs';

const PORT = Number(process.env.PRICE_API_PORT || 8787);
const CACHE_TTL_MS = Number(process.env.PRICE_CACHE_TTL_MS || 5 * 60 * 1000); // 5 phút: khách mở trang là refresh nền
// Quá 30 phút không cào lại được thì coi như không kiểm chứng -> khoá bán (tránh bán giá cũ)
const STALE_BLOCK_MS = Number(process.env.PRICE_STALE_BLOCK_MS || 30 * 60 * 1000);
const CACHE_FILE = path.resolve('server/price-cache.json');
const MANIFEST_FILE = path.resolve('server/catalog-150.json');

const cache = new Map(); // key -> { at, data }

// ---------- Auth + rate limit ----------
const KEY_FILE = path.join(process.env.HOME || '', '.config/tavy/price-api.key');
const API_KEY = process.env.PRICE_API_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '');
const RL_WINDOW_MS = 60_000;
const RL_MAX = Number(process.env.PRICE_RL_MAX || 30);
const rl = new Map(); // ip -> { count, resetAt }

function rateLimited(ip) {
  const now = Date.now();
  const e = rl.get(ip);
  if (!e || now > e.resetAt) { rl.set(ip, { count: 1, resetAt: now + RL_WINDOW_MS }); return false; }
  e.count++;
  return e.count > RL_MAX;
}

// ---------- Telegram alert ----------
function readEnv(key) {
  if (process.env[key]) return process.env[key];
  try {
    const line = fs.readFileSync(path.resolve('.env'), 'utf8').split('\n').find((l) => l.startsWith(key + '='));
    return line ? line.slice(key.length + 1).trim() : '';
  } catch { return ''; }
}
const alertLog = []; // { at }
async function sendTelegram(text) {
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  const chat = readEnv('TELEGRAM_CHAT_ID');
  if (!token || !chat) return false;
  const now = Date.now();
  while (alertLog.length && now - alertLog[0] > 3600_000) alertLog.shift();
  if (alertLog.length >= 10) return false; // chống spam
  alertLog.push(now);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML' }),
    });
    return r.ok;
  } catch { return false; }
}


// Chỉ cho phép URL mall thuộc allowlist — chặn SSRF qua /price?url=
const MALL_HOSTS = ['lotteon.com'];
function isAllowedMallUrl(raw) {
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return MALL_HOSTS.some((d) => h === d || h.endsWith('.' + d));
  } catch { return false; }
}

function authorized(req) {
  if (!API_KEY) return true;
  const given = req.headers['x-api-key'] || '';
  return given.length === API_KEY.length && given === API_KEY;
}

function loadCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    for (const [k, v] of Object.entries(raw.items || {})) cache.set(k, v);
    console.log(`[price-api] loaded ${cache.size} cached prices`);
  } catch {}
}
loadCache();

function saveCache() {
  try {
    const tmp = CACHE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ savedAt: new Date().toISOString(), items: Object.fromEntries(cache) }));
    fs.renameSync(tmp, CACHE_FILE);
  } catch (e) { console.error('[price-api] saveCache', e.message); }
}

function keyFor(item) {
  return item.source === 'oy' ? `oy:${item.goodsNo}` : `mall:${item.url}`;
}

// Hàng đợi sweep: chỉ 1 vòng chạy tại một thời điểm, gộp list mới vào pending.
// Không gộp thì mỗi 45 phút lại spawn 1 vòng song song → 429 và SKU cuối không bao giờ tới lượt.
const refreshPending = new Map(); // goodsNo -> mode ('detail' | 'search')
let refreshRunning = false;

function queueRefresh(list, mode = 'detail') {
  for (const g of list) {
    const prev = refreshPending.get(g);
    // detail thắng search: nếu SKU đã được yêu cầu lấy options thì đừng hạ xuống search.
    refreshPending.set(g, prev === 'detail' ? 'detail' : mode);
  }
  if (!refreshRunning) drainRefresh();
}

async function drainRefresh() {
  refreshRunning = true;
  const batch = [];
  try {
    while (refreshPending.size) {
      const g = refreshPending.keys().next().value;
      const mode = refreshPending.get(g);
      refreshPending.delete(g);
      const d = await fetchOY(g, { priority: 0, mode });
      if (d.ok || d.discontinued) {
        const key = `oy:${g}`;
        const val = d.ok ? d : { ...d, ok: false, error: 'discontinued' };
        const prev = cache.get(key)?.data;
        cache.set(key, { at: Date.now(), data: val });
        batch.push({ key, data: val });
        // Sweep cũng phải đồng bộ products (status + options), không chỉ mirror giá:
        // nếu thiếu, SKU không có khách xem sẽ giữ option/status cũ hàng tuần.
        if (val.ok) {
          if (mode === 'search') {
            syncPriceOnly(key, val).catch(() => {});
            // Giá/tồn kho đổi thì options có thể đã đổi theo → lấy detail để đồng bộ phân loại.
            const changed = !prev?.ok || prev.salePrice !== val.salePrice
              || Boolean(prev.soldOut) !== Boolean(val.soldOut);
            if (changed) queueRefresh([g], 'detail');
          } else {
            syncProductFromLive(key, val).catch(() => {});
          }
        } else if (d.discontinued) {
          // Search có thể thiếu SKU tạm thời (index lag) → xác nhận bằng detail
          // trước khi khoá bán, tránh ẩn oan sản phẩm đang bán.
          const confirm = await fetchOY(g, { priority: 0, mode: 'detail' });
          if (confirm.discontinued) markDiscontinued(g).catch(() => {});
        }
        if (batch.length >= 25) { saveCache(); mirrorPrices(batch.splice(0)).catch(() => {}); }
      }
    }
    if (batch.length) { saveCache(); mirrorPrices(batch).catch(() => {}); }
  } catch (e) {
    console.warn('[refresh-oy]', String(e).slice(0, 120));
  } finally {
    refreshRunning = false;
  }
}

function fresh(entry) {
  return entry && Date.now() - entry.at < CACHE_TTL_MS;
}

async function liveFetch(item, { priority = 1 } = {}) {
  return item.source === 'oy' ? fetchOY(item.goodsNo, { priority }) : fetchMall(item.url);
}

// Refresh nền, gộp request trùng key (single-flight). Không bao giờ làm mất giá tốt đang có.
const refreshing = new Map();
function refreshInBackground(key, item) {
  if (refreshing.has(key)) return refreshing.get(key);
  const p = (async () => {
    const data = await liveFetch(item);
    if (data?.ok) {
      cache.set(key, { at: Date.now(), data });
      saveCache();
      mirrorPrices([{ key, data }]).catch(() => {});
      // giá vừa cào -> đẩy ngay vào products để list/card/giỏ không chờ job 30'
      syncProductFromLive(key, data).catch(() => {});
    } else if (data?.discontinued) {
      // SP ngừng bán: ghi tombstone để web không hiện giá cũ
      cache.set(key, { at: Date.now(), data: { ...data, ok: false, error: 'discontinued' } });
      saveCache();
      mirrorPrices([{ key, data: { ...data, ok: false, error: 'discontinued' } }]).catch(() => {});
      if (key.startsWith('oy:')) markDiscontinued(key.slice(3)).catch(() => {});
    } else if (data?.status === 429) {
      console.warn(`[price-api] refresh 429 ${key}`);
    }
    return data;
  })().catch((e) => ({ ok: false, error: String(e).slice(0, 120) })).finally(() => refreshing.delete(key));
  refreshing.set(key, p);
  return p;
}

function shape(data, withOptions) {
  if (withOptions || !data || !data.options) return data;
  const { options, ...rest } = data;
  return rest;
}

function withMeta(entry, extra = {}) {
  const ageSec = Math.round((Date.now() - entry.at) / 1000);
  return { ...entry.data, cached: true, ageSec, cachedAt: new Date(entry.at).toISOString(), ...extra };
}

function send(res, code, obj) {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type,x-api-key',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
  const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  if (u.pathname !== '/health' && !isLoopback) {
    if (!authorized(req)) return send(res, 401, { ok: false, error: 'unauthorized' });
    if (rateLimited(ip)) return send(res, 429, { ok: false, error: 'rate_limited' });
  }
  try {
    if (u.pathname === '/health') {
      return send(res, 200, {
        ok: true, service: 'price-api', cacheSize: cache.size,
        newestCacheAgeSec: cache.size
          ? Math.round((Date.now() - Math.max(...[...cache.values()].map((v) => v.at))) / 1000)
          : null,
        cacheTtlSec: CACHE_TTL_MS / 1000, oy: oyStats, oyWorker: oyWorkerInfo(),
        optionsCoverage: (() => {
          let manifestOy = null;
          try {
            manifestOy = new Set(JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8')).filter((x) => x.source === 'oy' && x.goodsNo).map((x) => `oy:${x.goodsNo}`));
          } catch {}
          const oy = [...cache.entries()].filter(([k, v]) => k.startsWith('oy:') && !v?.data?.discontinued && (!manifestOy || manifestOy.has(k)));
          const withOpts = oy.filter(([, v]) => Array.isArray(v?.data?.options) && v.data.options.length > 0);
          return { oy: oy.length, withOptions: withOpts.length, pct: oy.length ? Math.round((withOpts.length / oy.length) * 100) : 0 };
        })(),
        uptime: Math.round(process.uptime()),
      });
    }

    // Toàn bộ cache cho storefront (Gate 1)
    if (u.pathname === '/prices') {
      const items = {};
      for (const [k, v] of cache) items[k] = { ...v.data, cachedAt: new Date(v.at).toISOString(), ageSec: Math.round((Date.now() - v.at) / 1000) };
      return send(res, 200, { ok: true, ttlSec: CACHE_TTL_MS / 1000, items });
    }

    // Một SKU: cache tươi → trả ngay; cache cũ → trả ngay (stale) + refresh nền; chưa có → cào mới
    if (u.pathname === '/price') {
      const goodsNo = u.searchParams.get('goodsNo');
      const url = u.searchParams.get('url');
      if (url && !isAllowedMallUrl(url)) return send(res, 400, { ok: false, error: 'url_not_allowed' });
      const item = goodsNo ? { source: 'oy', goodsNo } : url ? { source: 'mall', url } : null;
      if (!item) return send(res, 400, { ok: false, error: 'goodsNo or url required' });
      const key = keyFor(item);
      const hit = cache.get(key);
      const force = Boolean(u.searchParams.get('force'));
      // options chỉ trả khi client hỏi — giữ payload mặc định nhẹ
      const withOptions = u.searchParams.get('options') === '1' || u.searchParams.get('withOptions') === '1';

      if (hit && !force) {
        if (fresh(hit)) return send(res, 200, shape(withMeta(hit), withOptions));
        const age = Date.now() - hit.at;
        // Cũ quá 30 phút: chờ cào lại; fail thì khoá bán thay vì bán theo giá cũ
        if (age > STALE_BLOCK_MS) {
          const data = await refreshInBackground(key, item);
          if (data?.ok) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
          if (data?.discontinued) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
          return send(res, 200, {
            ok: false,
            error: 'stale_too_old',
            ageSec: Math.round(age / 1000),
            liveError: data?.error || 'unavailable',
          });
        }
        // Trang chi tiết (options=1): chờ cào lại tối đa 7s để khách thấy giá/tồn kho hiện tại.
        // Trang list vẫn trả stale ngay để không chậm.
        if (withOptions) {
          const data = await Promise.race([
            refreshInBackground(key, item),
            new Promise((r) => setTimeout(() => r(null), 7000)),
          ]);
          if (data?.ok) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
          if (data?.discontinued) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
        } else {
          refreshInBackground(key, item);
        }
        return send(res, 200, shape(withMeta(hit, { stale: true, refreshing: true }), withOptions));
      }

      const data = await refreshInBackground(key, item);
      if (data?.ok) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
      if (data?.discontinued) return send(res, 200, shape({ ...data, cached: false, ageSec: 0 }, withOptions));
      if (hit) return send(res, 200, shape(withMeta(hit, { stale: true, liveError: data?.error || 'unavailable' }), withOptions));
      return send(res, 200, shape(data || { ok: false, error: 'unavailable' }, withOptions));
    }

    // Sweep đẩy giá vào cache (loopback only) — tránh để sweep chiếm session OY của khách
    if (u.pathname === '/ingest' && req.method === 'POST') {
      if (!isLoopback) return send(res, 403, { ok: false, error: 'loopback_only' });
      let body = '';
      for await (const chunk of req) body += chunk;
      const items = (JSON.parse(body || '{}').items || []).slice(0, 500);
      const written = [];
      for (const it of items) {
        if (!it?.key) continue;
        const data = it.data || it;
        if (!data?.ok) continue;
        cache.set(it.key, { at: Number(it.at) || Date.now(), data });
        written.push({ key: it.key, data });
      }
      if (written.length) { saveCache(); mirrorPrices(written).catch(() => {}); }
      return send(res, 200, { ok: true, ingested: written.length, cacheSize: cache.size });
    }

    // Sweep OY chạy trong chính worker của API (1 session, ưu tiên khách) — loopback only
    if (u.pathname === '/refresh-oy' && req.method === 'POST') {
      if (!isLoopback) return send(res, 403, { ok: false, error: 'loopback_only' });
      let body = '';
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body || '{}');
      const list = [...new Set((payload.goodsNo || []).filter(Boolean))].slice(0, 600);
      const mode = payload.mode === 'search' ? 'search' : 'detail';
      if (!list.length) return send(res, 400, { ok: false, error: 'goodsNo required' });
      queueRefresh(list, mode);
      return send(res, 200, { ok: true, queued: list.length, mode, pending: refreshPending.size });
    }

    // Gate 2: batch verify, KHÔNG cache
    if (u.pathname === '/verify' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const items = (JSON.parse(body || '{}').items || []).slice(0, 30);
      if (!items.length) return send(res, 400, { ok: false, error: 'items required' });
      const results = await Promise.all(items.map(async (it) => {
        const item = it.source ? it : it.goodsNo ? { source: 'oy', goodsNo: it.goodsNo } : { source: 'mall', url: it.url };
        if (item.source === 'mall' && !isAllowedMallUrl(item.url || '')) {
          return { ok: false, error: 'url_not_allowed', key: keyFor(item) };
        }
        const data = await liveFetch(item);
        return { ...data, key: keyFor(item) };
      }));
      return send(res, 200, { ok: results.every((r) => r.ok), results });
    }

    // Alert admin khi Gate 2 không xác nhận được giá
    if (u.pathname === '/alert' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      const items = Array.isArray(payload.items) ? payload.items.slice(0, 8) : [];
      const lines = items.map((x) => `• ${x.name || 'SP'}: ${x.reason || x.message || 'không rõ'}`);
      const text = `🚫 <b>Checkout bị giữ do giá</b>\n${lines.join('\n') || 'Không có chi tiết'}\n<i>${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</i>`;
      const sent = await sendTelegram(text);
      return send(res, 200, { ok: true, sent });
    }

    // Manifest 150 SKU
    if (u.pathname === '/manifest') {
      const m = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
      return send(res, 200, { ok: true, total: m.length, items: m });
    }

    return send(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e).slice(0, 200) });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`[price-api] http://127.0.0.1:${PORT} (ttl ${CACHE_TTL_MS / 1000}s)`));

process.on('SIGTERM', async () => { closeOyWorker(); await closeBrowser(); process.exit(0); });
process.on('SIGINT', async () => { closeOyWorker(); await closeBrowser(); process.exit(0); });
