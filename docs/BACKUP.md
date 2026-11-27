# Backup & khôi phục Tavy Korea

## Đang có gì

| Dữ liệu | Cách chạy | Nơi lưu |
|---|---|---|
| Firestore (808 doc: products, orders, price_cache, system_config, users, …) + Auth users + rules | `scripts/backup_firestore.mjs`, hằng ngày 03:20 (launchd `com.tavy.firestorebackup`) | `~/tavy-korea-backups/firestore/<YYYYMMDDHHmm>.tar.gz` + `gdrive:tavy-backups/firestore/` (giữ 14 bản local, 30 ngày trên Drive) |
| Firebase Storage (ảnh/video, ~1,2 GB) | `scripts/backup_storage.mjs`, Chủ nhật 04:10 (launchd `com.tavy.storagebackup`) | `~/tavy-korea-backups/storage/` + `gdrive:tavy-backups/storage/` |
| Code web + server | git | repo `~/tavy-korea` (commit thường xuyên) |
| Ảnh chính sản phẩm | tar thủ công | `~/tavy-korea-backups/imgs/` |

Kiểm tra nhanh:

```bash
node scripts/backup_firestore.mjs --out=/tmp/check   # chạy tay 1 bản
cat ~/tavy-korea-backups/firestore/<bản mới nhất>/_manifest.json
tail -5 /tmp/firestore-backup.launchd.log
rclone ls gdrive:tavy-backups/firestore | tail -3
```

## Khôi phục khi project cũ chết

1. Tạo project Firebase mới, bật Firestore (region `asia-northeast3`) + Auth (Email/Password, Google).
2. Tải service account JSON của project mới, lưu ngoài repo.
3. Deploy rules:
   ```bash
   cp ~/tavy-korea-backups/firestore/<bản>/rules/firestore.rules .
   npx firebase deploy --only firestore:rules,firestore:indexes --project <project-mới>
   ```
4. Nạp dữ liệu:
   ```bash
   node scripts/restore_firestore.mjs \
     --from=$HOME/tavy-korea-backups/firestore/<bản> \
     --sa=/path/sa-moi.json --project=<project-mới>
   ```
   `--dry-run` trước để đếm. Auth import tự chạy kèm (giữ nguyên mật khẩu).
5. Trỏ web sang project mới: sửa `VITE_FIREBASE_*` trong `.env.production` (hoặc Vercel env), `npx vite build && npx vercel deploy --prod`.
6. Dựng lại Cloud Run từ source có sẵn trong repo: `api/scrapeOliveYoung.js` (scrapejina), `api/createPayOSPaymentLink.js`, `api/payosWebhook.js`. Cập nhật URL trong `src/services/*.js` + `vercel.json` (CSP) nếu URL đổi.
7. Price API: SA mới cho `server/price-api.mjs` (biến môi trường `GOOGLE_APPLICATION_CREDENTIALS`), mirror `price_cache` sẽ tự đầy lại sau lượt cào đầu.
8. Domain: giữ `tavyorder.vercel.app` (Vercel độc lập với GCP), chỉ cần đổi env là xong.

Thời gian ước tính: 15–20 phút, trong đó restore 808 doc ~30 giây.

## Lưu ý

- Bản backup chứa `passwordHash`/`passwordSalt` của user → coi như dữ liệu mật, không gửi qua chat, không commit.
- Drive đang dùng client_id mặc định của rclone (sẽ ngừng hoạt động trong 2026) → nên tạo client_id riêng khi rảnh.
- Backup chỉ cứu dữ liệu; web vẫn phụ thuộc project cũ cho tới khi migrate. Muốn hết rủi ro thì phải chuyển hẳn sang project mới.
