#!/usr/bin/env node
/**
 * Khôi phục backup do scripts/backup_firestore.mjs tạo ra.
 *
 *   node scripts/restore_firestore.mjs --from=/path/to/202611270953 --dry-run
 *   node scripts/restore_firestore.mjs --from=... --sa=/path/new-sa.json --project=new-project
 *
 * --dry-run   chỉ đọc và đếm, không ghi
 * --sa        service account của project đích (mặc định: SA cũ)
 * --project   project đích (mặc định: tavyorder)
 * --only=products,orders   chỉ khôi phục vài collection
 * --auth      khôi phục luôn user (mặc định bật khi không có --only)
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createRequire } from 'node:module';

const require = createRequire('/Users/tan/tavy-korea/functions/package.json');
const admin = require('firebase-admin');

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};
const SRC = arg('from');
if (!SRC) { console.error('Thiếu --from=<thư mục backup>'); process.exit(1); }
const SA = arg('sa', '/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json');
const PROJECT = arg('project', 'tavyorder');
const DRY = process.argv.includes('--dry-run');
const ONLY = arg('only', '') ? arg('only').split(',').map((s) => s.trim()) : null;
const WITH_AUTH = ONLY ? process.argv.includes('--auth') : !process.argv.includes('--no-auth');

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(SA, 'utf8'))), projectId: PROJECT });
const db = admin.firestore();

const manifestPath = path.join(SRC, '_manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
console.log(`Nguồn: ${SRC}${manifest ? ` (tạo ${manifest.createdAt}, ${manifest.totalDocs} docs)` : ''}`);
console.log(`Đích : ${PROJECT}${DRY ? ' [DRY-RUN]' : ''}`);

const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.ndjson') && !f.startsWith('_'));
let total = 0;

for (const f of files) {
  const col = f.replace(/\.ndjson$/, '');
  if (ONLY && !ONLY.includes(col)) continue;
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(SRC, f)), crlfDelay: Infinity });
  let batch = db.batch();
  let n = 0;
  let pending = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    const { __id, ...data } = rec;
    if (!DRY) batch.set(db.collection(col).doc(__id), data, { merge: false });
    n++; pending++;
    if (pending === 400) {
      if (!DRY) await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (!DRY && pending > 0) await batch.commit();
  total += n;
  console.log(`  ${col}: ${n} docs${DRY ? '' : ' -> đã ghi'}`);
}

if (WITH_AUTH && fs.existsSync(path.join(SRC, '_auth_users.ndjson'))) {
  const users = fs.readFileSync(path.join(SRC, '_auth_users.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  if (DRY) {
    console.log(`  auth: ${users.length} users (dry-run)`);
  } else {
    // importUsers cần passwordHash dạng base64 và passwordSalt
    const payload = users.map((u) => ({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      displayName: u.displayName,
      phoneNumber: u.phoneNumber,
      photoURL: u.photoURL,
      disabled: u.disabled,
      metadata: u.metadata,
      providerData: u.providerData,
      passwordHash: u.passwordHash ? Buffer.from(u.passwordHash, 'base64') : undefined,
      passwordSalt: u.passwordSalt ? Buffer.from(u.passwordSalt, 'base64') : undefined,
    }));
    const res = await admin.auth().importUsers(payload, { hash: { algorithm: 'BCRYPT' } });
    console.log(`  auth: ${payload.length - res.failureCount} ok / ${res.failureCount} lỗi`);
    res.errors.slice(0, 5).forEach((e) => console.log('   ', e.index, e.error.message));
  }
}

console.log(`DONE ${total} docs${DRY ? ' (không ghi gì)' : ''}`);
process.exit(0);
