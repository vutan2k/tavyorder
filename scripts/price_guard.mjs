#!/usr/bin/env node
/**
 * Guard giá TAVY: chạy mỗi 30', chỉ cảnh báo Telegram khi bất thường.
 *   node scripts/price_guard.mjs            # kiểm tra, gửi cảnh báo nếu cần
 *   node scripts/price_guard.mjs --dry     # chỉ in, không gửi
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

const API = process.env.PRICE_API || 'http://127.0.0.1:8787';
const STATE = path.resolve('reports/price_guard_state.json');
const LOG = path.resolve('reports/price_guard.log');
const DRY = process.argv.includes('--dry');
// Mặc định chỉ ghi log: thông báo 성공률 mỗi 30' là nhiễu (sweep quét cả SKU ngừng bán).
// Bật lại Telegram khi cần: PRICE_GUARD_NOTIFY=1
const NOTIFY = process.env.PRICE_GUARD_NOTIFY === '1';

const log = (line) => {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
};

const readEnv = () => {
  try {
    const txt = fs.readFileSync(path.join(os.homedir(), '.hermes/.env'), 'utf8');
    const out = {};
    for (const l of txt.split('\n')) {
      const m = l.match(/^([A-Z_]+)=(.*)$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    return out;
  } catch { return {}; }
};

const telegram = async (text) => {
  if (DRY) return console.log('[dry]', text);
  if (!NOTIFY) return log(`[silent] ${text.replace(/\n/g, ' ')}`);
  const env = readEnv();
  const token = env.TELEGRAM_BOT_TOKEN;
  const chat = env.TELEGRAM_HOME_CHANNEL || '8575761420';
  if (!token) return log('WARN no TELEGRAM_BOT_TOKEN');
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) { log(`ERR telegram ${e.message}`); }
};

if (process.argv.includes('--test')) {
  await telegram('✅ <b>가격 가드</b> 활성화 (30분 주기)');
  console.log('test sent');
  process.exit(0);
}

const driftCheck = async () => {
  const require2 = createRequire(path.resolve('functions/package.json'));
  const admin = require2('firebase-admin');
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.tavy_secrets/tavyorder-b468df3c9f69.json'), 'utf8'))) });
  }
  const db = admin.firestore();
  const cacheSnap = await db.collection('price_cache').get();
  const live = new Map();
  cacheSnap.forEach((d) => {
    const v = d.data();
    if (String(v.key).startsWith('oy:') && Array.isArray(v.options)) live.set(String(v.key).slice(3), v.options);
  });
  const prods = await db.collection('products').get();
  let skuDrift = 0, optDrift = 0;
  prods.forEach((d) => {
    const v = d.data();
    if (v.status === 'archived' || v.isActive === false) return;
    const lo = live.get(v.goodsNo);
    if (!lo) return;
    const byName = new Map(lo.filter((o) => o.n).map((o) => [String(o.n).replace(/\s+/g, ''), o]));
    let bad = 0;
    for (const o of (v.options || [])) {
      if (o.match_type !== 'name' && o.match_type !== 'fuzzy') continue;
      const hit = byName.get(String(o.name_kr || '').replace(/\s+/g, ''));
      if (!hit || !hit.p || !o.price_krw) continue;
      if (Math.abs(hit.p - Number(o.price_krw)) / hit.p > 0.1) bad++;
    }
    if (bad) { skuDrift++; optDrift += bad; }
  });
  return { skuDrift, optDrift };
};

let drift = null;
try { drift = await driftCheck(); } catch (e) { log(`WARN drift check ${e.message}`); }

const alerts = [];
let h = null;
try {
  const r = await fetch(`${API}/health`, { signal: AbortSignal.timeout(8000) });
  h = await r.json();
} catch (e) {
  alerts.push(`가격 API 응답 없음: ${e.message}`);
}
if (h) {
  const w = h.oyWorker || {};
  const prev = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  const d429 = Math.max(0, (w.rateLimited || 0) - (prev.rateLimited || 0));
  const dReq = Math.max(0, (w.requests || 0) - (prev.requests || 0));
  const dOk = Math.max(0, (w.ok || 0) - (prev.ok || 0));
  const dDisc = Math.max(0, (w.discontinued || 0) - (prev.discontinued || 0));
  // SKU ngừng bán không tính là lỗi cào -> loại khỏi mẫu
  const dEff = Math.max(0, dReq - dDisc);
  const okRate = dEff ? dOk / dEff : 1;

  if (d429 >= 10) alerts.push(`올리브영 429: 이번 주기 +${d429}건`);
  // Không cảnh báo 성공률: mẫu gồm cả SKU ngừng bán/remap nên luôn thấp giả tạo.
  // Chỉ khi vừa 429 nhiều vừa ok thấp mới đáng báo.
  if (d429 >= 10 && dEff >= 20 && okRate < 0.5) alerts.push(`올리브영 성공률 ${Math.round(okRate * 100)}% (${dOk}/${dEff})`);
  if (!w.alive && (w.queue || 0) > 0) alerts.push(`올리브영 워커 중단, 대기 ${w.queue}개`);
  const cov = h.optionsCoverage || {};
  if (cov.pct != null && cov.pct < 95) alerts.push(`옵션 커버리지 ${cov.pct}% (${cov.withOptions}/${cov.oy})`);
  if (h.newestCacheAgeSec != null && h.newestCacheAgeSec > 3600) alerts.push(`캐시 ${Math.round(h.newestCacheAgeSec / 60)}분 경과`);

  if (drift && drift.skuDrift > 5) alerts.push(`DB 가격 편차 10% 초과: ${drift.skuDrift}개 SKU / ${drift.optDrift}개 옵션`);

  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify({ rateLimited: w.rateLimited || 0, requests: w.requests || 0, ok: w.ok || 0, discontinued: w.discontinued || 0, at: Date.now() }));
  log(`ok cache=${h.cacheSize} cov=${cov.pct}% dReq=${dReq} dOk=${dOk} d429=${d429} drift=${drift ? `${drift.skuDrift}sku/${drift.optDrift}opt` : 'n/a'}`);

  if (alerts.length) await telegram(`⚠️ <b>가격 가드</b>\n${alerts.map((a) => `• ${a}`).join('\n')}`);
}
if (alerts.length === 0) console.log('OK');
else { console.log('ALERTS:\n' + alerts.join('\n')); if (!h) await telegram(`⚠️ <b>가격 가드</b>\n${alerts.map((a) => `• ${a}`).join('\n')}`); }
