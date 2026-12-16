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
const ROOT = process.env.TAVY_BACKUP_ROOT || '/Users/tan/tavy-korea-backups/firestore';
const repoEarly = '/Users/tan/tavy-korea';
const argOut = process.argv.find((a) => a.startsWith('--out='));
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const OUT = argOut ? argOut.split('=')[1] : path.join(ROOT, stamp);

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(KEY, 'utf8'))), projectId: PROJECT });
const db = admin.firestore();

fs.mkdirSync(path.join(OUT, 'rules'), { recursive: true });

const manifest = { project: PROJECT, createdAt: new Date().toISOString(), collections: {}, authUsers: 0, totalDocs: 0 };

// Mốc so sánh: manifest của bản backup gần nhất trước đó
let prevTotal = 0;
try {
  const prevDirs = fs.readdirSync(ROOT).filter((f) => /^\d{12}$/.test(f)).sort();
  const prev = prevDirs[prevDirs.length - 1];
  if (prev) prevTotal = JSON.parse(fs.readFileSync(path.join(ROOT, prev, '_manifest.json'), 'utf8')).totalDocs || 0;
} catch { /* bản đầu tiên thì bỏ qua */ }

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

// Chốt an toàn: DB tụt >20% so với bản trước thì coi là bất thường (sync lỗi / xoá nhầm)
const suspicious = prevTotal > 0 && manifest.totalDocs < prevTotal * 0.8;
if (suspicious) {
  console.log(`  CẢNH BÁO: số doc tụt bất thường ${prevTotal} -> ${manifest.totalDocs}. Giữ nguyên bản cũ, không prune.`);
  try {
    const envText = fs.readFileSync(path.join(repoEarly, '.env'), 'utf8');
    const pick = (k) => (envText.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1]?.trim();
    const token = pick('TELEGRAM_BOT_TOKEN');
    const chat = pick('TELEGRAM_CHAT_ID');
    if (token && chat && process.env.TAVY_BACKUP_NO_ALERT !== '1') {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: `⚠️ Backup Firestore bất thường: ${prevTotal} -> ${manifest.totalDocs} docs. Bản cũ được giữ nguyên.` }),
      });
    }
  } catch { /* không chặn backup vì lỗi cảnh báo */ }
}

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

// Đẩy bản nén lên Firebase Storage (offsite, cùng project) — không phụ thuộc rclone/PATH
try {
  if (process.env.TAVY_BACKUP_DRY === '1') throw new Error('dry-run');
  const bucket = admin.storage().bucket('tavyorder.firebasestorage.app');
  const dest = `backups/firestore/${path.basename(tgz)}`;
  await bucket.upload(tgz, { destination: dest, resumable: false, metadata: { contentType: 'application/gzip' } });
  const [files] = await bucket.getFiles({ prefix: 'backups/firestore/' });
  let pruned = 0;
  for (const f of files) {
    const [md] = await f.getMetadata();
    if (!suspicious && Date.now() - new Date(md.updated).getTime() > 30 * 864e5) { await f.delete(); pruned++; }
  }
  console.log(`  đã đẩy lên Storage: ${dest} (xoá ${pruned} bản >30 ngày)`);
} catch (e) {
  console.log('  CẢNH BÁO: không đẩy được lên Storage:', String(e.message).slice(0, 160));
}

// Đẩy bản nén lên Google Drive (offsite) — lỗi mạng không làm hỏng backup local
try {
  if (process.env.TAVY_BACKUP_DRY === '1') throw new Error('dry-run');
  const rclone = ['/Users/tan/.local/bin/rclone', '/usr/local/bin/rclone', '/opt/homebrew/bin/rclone'].find((p) => fs.existsSync(p)) || 'rclone';
  execFileSync(rclone, ['copy', tgz, 'gdrive:tavy-backups/firestore/', '--no-traverse'], { stdio: 'pipe', timeout: 300000 });
  if (!suspicious) execFileSync(rclone, ['delete', 'gdrive:tavy-backups/firestore/', '--min-age', '30d'], { stdio: 'pipe', timeout: 120000 });
  console.log('  đã đẩy lên gdrive:tavy-backups/firestore/');
} catch (e) {
  console.log('  CẢNH BÁO: không đẩy được lên Drive:', String(e.message).slice(0, 120));
}

// Giữ 14 bản gần nhất: xoá cả .tar.gz lẫn thư mục giải nén cùng timestamp
const KEEP = 14;
const snaps = fs.readdirSync(ROOT).filter((f) => /^\d{12}(\.tar\.gz)?$/.test(f)).map((f) => f.replace(/\.tar\.gz$/, ''));
const uniq = [...new Set(snaps)].sort();
const drop = suspicious ? [] : uniq.slice(0, Math.max(0, uniq.length - KEEP));
for (const old of drop) {
  for (const p of [path.join(ROOT, old), path.join(ROOT, `${old}.tar.gz`)]) {
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
  }
}
console.log(`  giữ lại ${Math.min(uniq.length, KEEP)} bản backup`);
process.exit(0);
