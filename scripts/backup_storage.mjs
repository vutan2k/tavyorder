#!/usr/bin/env node
/**
 * Backup file trong Firebase Storage (ảnh/video sản phẩm) về máy + Google Drive.
 *
 *   node scripts/backup_storage.mjs            # đồng bộ tăng dần
 *   node scripts/backup_storage.mjs --full     # tải lại toàn bộ
 *
 * Đích: ~/tavy-korea-backups/storage/  (giữ nguyên cấu trúc)
 *       gdrive:tavy-backups/storage/
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire('/Users/tan/tavy-korea/functions/package.json');
const admin = require('firebase-admin');

const KEY = '/Users/tan/.tavy_secrets/tavyorder-b468df3c9f69.json';
const DEST = '/Users/tan/tavy-korea-backups/storage';
const FULL = process.argv.includes('--full');

admin.initializeApp({
  credential: admin.credential.cert(JSON.parse(fs.readFileSync(KEY, 'utf8'))),
  storageBucket: 'tavyorder.firebasestorage.app',
});

fs.mkdirSync(DEST, { recursive: true });
const [files] = await admin.storage().bucket().getFiles();

let downloaded = 0;
let skipped = 0;
let bytes = 0;
for (const f of files) {
  const target = path.join(DEST, f.name);
  const size = Number(f.metadata.size || 0);
  if (!FULL && fs.existsSync(target) && fs.statSync(target).size === size) {
    skipped++;
    continue;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  await new Promise((resolve, reject) => {
    f.createReadStream()
      .on('error', reject)
      .on('end', resolve)
      .pipe(fs.createWriteStream(target));
  });
  downloaded++;
  bytes += size;
  if (downloaded % 200 === 0) console.log(`  ${downloaded} file…`);
}

console.log(`DONE tải ${downloaded} file (${(bytes / 1048576).toFixed(0)} MB), bỏ qua ${skipped} file đã có`);

try {
  execFileSync('rclone', ['copy', DEST, 'gdrive:tavy-backups/storage/', '--transfers', '8', '--no-traverse'], {
    stdio: 'pipe',
    timeout: 3600000,
  });
  console.log('  đã đẩy lên gdrive:tavy-backups/storage/');
} catch (e) {
  console.log('  CẢNH BÁO: không đẩy được lên Drive:', String(e.message).slice(0, 120));
}
process.exit(0);
