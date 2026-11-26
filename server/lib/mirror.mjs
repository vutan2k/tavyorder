/**
 * Mirror giá sang Firestore `price_cache/{encodeURIComponent(key)}` để web vẫn có giá
 * khi Mac/tunnel chết. Ghi bằng service account (bỏ qua rules); lỗi thì im lặng, không chặn API.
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
let pending = Promise.resolve();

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
    console.log('[mirror] firestore ready');
  } catch (e) {
    initFailed = true;
    console.warn('[mirror] disabled:', String(e.message || e).slice(0, 160));
  }
  return db;
}

export function priceDocId(key) {
  return encodeURIComponent(key);
}

function toFields(key, d) {
  return {
    key,
    ok: Boolean(d.ok),
    source: d.source || (key.startsWith('oy:') ? 'oliveyoung' : 'lotteon'),
    goodsNo: d.goodsNo || null,
    url: d.url || null,
    salePrice: d.salePrice ?? null,
    originPrice: d.originPrice ?? null,
    priceKrw: d.priceKrw ?? null,
    originPriceKrw: d.originPriceKrw ?? null,
    soldOut: Boolean(d.soldOut),
    title: d.title || null,
    options: Array.isArray(d.options) ? d.options.slice(0, 200) : null,
    error: d.error || null,
    discontinued: Boolean(d.discontinued),
    updatedAt: Date.now(),
    updatedAtIso: new Date().toISOString(),
  };
}

export async function mirrorPrices(items) {
  const store = init();
  if (!items?.length) return 0;
  if (process.env.MIRROR_DEBUG) console.log('[mirror] call', items.length, items.map((x) => x?.key).slice(0, 3));
  if (!store) return 0;
  const valid = items.filter((x) => x?.key && x?.data && (x.data.ok || x.data.discontinued));
  if (!valid.length) return 0;
  pending = pending.then(async () => {
    let n = 0;
    for (let i = 0; i < valid.length; i += 400) {
      const batch = store.batch();
      for (const { key, data } of valid.slice(i, i + 400)) {
        batch.set(store.collection('price_cache').doc(priceDocId(key)), toFields(key, data), { merge: true });
        n++;
      }
      await batch.commit();
    }
    return n;
  }).catch((e) => { console.warn('[mirror] write failed:', String(e.message || e).slice(0, 160)); return 0; });
  return pending;
}
