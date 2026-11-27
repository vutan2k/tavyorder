#!/usr/bin/env node
/**
 * Backup toàn bộ Firestore + Auth users + security rules của project.
 *
 *   node scripts/backup_firestore.mjs                 # backup đầy đủ
 *   node scripts/backup_firestore.mjs --out=/path     # đổi thư mục đích
 *
 * Kết quả: ~/tavy-korea-backups/firestore/<YYYYMMDD_HHMM>/
 *   <collection>.ndjson   mỗi dòng 1 doc, kèm __id
 *   _auth_users.ndjson    user kèm passwordHash/passwordSalt (khôi phục được mật khẩu)
 *   _manifest.json        số doc từng collection để verify
 *   rules/…               firestore.rules, firestore.indexes.json, storage.rules, .firebaserc
 * và file nén .tar.gz cùng chỗ.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire('/Users/tan/tavy-korea/functions/package.json');
const admin = require('firebase-admin');

const KEY = process.env.TAVY_SA_KEY || '/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json';
const PROJECT = 'tavyorder';
const ROOT = '/Users/tan/tavy-korea-backups/firestore';
const argOut = process.argv.find((a) => a.startsWith('--out='));
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const OUT = argOut ? argOut.split('=')[1] : path.join(ROOT, stamp);

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(KEY, 'utf8'))), projectId: PROJECT });
const db = admin.firestore();

fs.mkdirSync(path.join(OUT, 'rules'), { recursive: true });

const manifest = { project: PROJECT, createdAt: new Date().toISOString(), collections: {}, authUsers: 0, totalDocs: 0 };

const cols = await db.listCollections();
for (const col of cols) {
  const file = path.join(OUT, `${col.id}.ndjson`);
  const ws = fs.createWriteStream(file);
  let count = 0;
  // phân trang bằng doc id để tránh giữ toàn bộ snapshot trong RAM
  let last = null;
  for (;;) {
    let q = db.collection(col.id).orderBy(admin.firestore.FieldPath.documentId()).limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    for (const doc of snap.docs) {
      const rec = { __id: doc.id, ...doc.data() };
      ws.write(JSON.stringify(rec) + '\n');
      count++;
    }
    last = snap.docs[snap.docs.length - 1].id;
    if (snap.size < 500) break;
  }
  await new Promise((r) => ws.end(r));
  manifest.collections[col.id] = count;
  manifest.totalDocs += count;
  console.log(`  ${col.id}: ${count} docs`);
}

// Auth users (kèm hash mật khẩu để khôi phục nguyên trạng)
const authFile = path.join(OUT, '_auth_users.ndjson');
const aws = fs.createWriteStream(authFile);
let pageToken;
let authCount = 0;
do {
  const page = await admin.auth().listUsers(1000, pageToken);
  for (const u of page.users) {
    aws.write(JSON.stringify(u.toJSON()) + '\n');
    authCount++;
  }
  pageToken = page.pageToken;
} while (pageToken);
await new Promise((r) => aws.end(r));
manifest.authUsers = authCount;
console.log(`  auth users: ${authCount}`);

// Rules / indexes / firebase config
const repo = '/Users/tan/tavy-korea';
for (const f of ['firestore.rules', 'firestore.indexes.json', 'storage.rules', '.firebaserc', 'firebase.json']) {
  const src = path.join(repo, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, 'rules', f));
}

fs.writeFileSync(path.join(OUT, '_manifest.json'), JSON.stringify(manifest, null, 2));

// Nén lại, giữ bản lẻ để restore nhanh
const tgz = `${OUT}.tar.gz`;
execFileSync('tar', ['-czf', tgz, '-C', path.dirname(OUT), path.basename(OUT)]);
const size = (fs.statSync(tgz).size / 1024).toFixed(0);
console.log(`DONE ${manifest.totalDocs} docs / ${manifest.authUsers} users -> ${tgz} (${size} KB)`);

// Đẩy bản nén lên Google Drive (offsite) — lỗi mạng không làm hỏng backup local
try {
  execFileSync('rclone', ['copy', tgz, 'gdrive:tavy-backups/firestore/', '--no-traverse'], { stdio: 'pipe', timeout: 300000 });
  execFileSync('rclone', ['delete', 'gdrive:tavy-backups/firestore/', '--min-age', '30d'], { stdio: 'pipe', timeout: 120000 });
  console.log('  đã đẩy lên gdrive:tavy-backups/firestore/');
} catch (e) {
  console.log('  CẢNH BÁO: không đẩy được lên Drive:', String(e.message).slice(0, 120));
}

// Giữ 14 bản gần nhất
const all = fs.readdirSync(ROOT).filter((f) => f.endsWith('.tar.gz')).sort();
for (const old of all.slice(0, Math.max(0, all.length - 14))) fs.unlinkSync(path.join(ROOT, old));
console.log(`  giữ lại ${Math.min(all.length, 14)} bản backup`);
process.exit(0);
