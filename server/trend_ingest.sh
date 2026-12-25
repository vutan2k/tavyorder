#!/bin/bash
# Trend ingest hằng ngày: dò best/sale OY -> nạp tối đa 6 SKU -> build/deploy ảnh -> verify.
# Không xin duyệt. Có lock chống chạy chồng. Log: /tmp/tavy-trend.log
set -u
REPO=/Users/tan/tavy-korea
cd "$REPO" || exit 1
LOG=/tmp/tavy-trend.log
exec >> "$LOG" 2>&1
echo "=== $(date '+%F %T') trend start ==="

LOCK=/tmp/tavy-trend.lock
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "locked, skip"
  exit 0
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

PY="env -u PYTHONPATH /usr/bin/python3"

# 1. Dò ứng viên (12 để chọn ra tối đa 6 SKU hợp lệ)
$PY scripts/oy_discover.py --limit 12 --out=reports/oy_new.json || { echo "discover fail"; exit 0; }

# 2. Nạp tối đa 6 SKU (tự skip sai ngành/thiếu ảnh, publish gate trong script)
$PY scripts/ingest_new_oy.py --apply --max=6 || echo "ingest fail"

# 3. Có SKU mới hôm nay -> build + deploy để ảnh lên prod, rồi verify ảnh
NEW=$($PY scripts/trend_verify.py --count-new 2>/dev/null | tail -1)
echo "new_today=$NEW"
if [ "${NEW:-0}" -gt 0 ] 2>/dev/null; then
  npm run build && npx vercel deploy --prod --yes
  $PY scripts/trend_verify.py --verify-images || echo "verify fail"
  $PY scripts/trend_verify.py --notify || true
fi

echo "=== $(date '+%F %T') trend done ==="
