#!/usr/bin/env node
/**
 * Áp bản dịch tên phân loại (reports/options_vi.json) vào products.options.
 * - name_kr = chuỗi Hàn gốc, name/name_vi = bản dịch tiếng Việt.
 *   node scripts/apply_option_vi.mjs [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const APPLY = process.argv.includes('--apply');
const require = createRequire(path.resolve('functions/package.json'));
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync('/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json', 'utf8'))) });
const db = admin.firestore();

const dict = JSON.parse(fs.readFileSync('reports/options_vi.json', 'utf8'));
const dir = '/Users/tan/.hermes/cache/scratch/opt_vi';
if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir).filter((x) => /^out_\d+\.json$/.test(x))) {
    Object.assign(dict, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  }
}
console.log('từ điển:', Object.keys(dict).length);

let changed = 0, miss = 0;
const updates = [];
const snap = await db.collection('products').get();
for (const doc of snap.docs) {
  const p = doc.data();
  if (p.isActive === false) continue;
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => ({ ...o }));
  let dirty = false;
  for (const o of options) {
    const n = String(o.name_vi || o.name || '');
    if (!/[가-힣]/.test(n)) continue;
    const vi = dict[n];
    if (!vi) { miss++; console.log(`THIẾU: ${n.slice(0, 50)}`); continue; }
    o.name_kr = n;
    o.name = vi;
    o.name_vi = vi;
    dirty = true;
  }
  if (dirty) { changed++; updates.push({ id: doc.id, options }); }
}
console.log(`SP cần cập nhật: ${changed} | option thiếu bản dịch: ${miss}`);
if (APPLY) {
  for (let i = 0; i < updates.length; i += 400) {
    const b = db.batch();
    for (const u of updates.slice(i, i + 400)) b.update(db.collection('products').doc(u.id), { options: u.options });
    await b.commit();
  }
  console.log('applied', updates.length);
} else console.log('DRY-RUN');
process.exit(0);
