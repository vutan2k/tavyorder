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

# 0. Đã có bao nhiêu SKU trend hôm nay → chỉ nạp bù cho đủ 6
HAVE=$($PY scripts/trend_verify.py --count-new 2>/dev/null | tail -1)
REMAIN=$((6 - ${HAVE:-0}))
echo "have_today=$HAVE remain=$REMAIN"
if [ "$REMAIN" -le 0 ]; then
  echo "đủ 6 SKU hôm nay, bỏ qua"
  exit 0
fi

# 1. Dò ứng viên (10 để chọn ra tối đa REMAIN SKU hợp lệ)
$PY scripts/oy_discover.py --want 10 --limit 20 --max-seconds 240 --out=reports/oy_new.json || { echo "discover fail"; exit 0; }

# 2. Nạp phần còn thiếu (tự skip sai ngành/thiếu ảnh, publish gate trong script)
$PY scripts/ingest_new_oy.py --apply --max=$REMAIN || echo "ingest fail"

# 3. Có SKU mới hôm nay -> build + deploy để ảnh lên prod, rồi verify ảnh
NEW=$($PY scripts/trend_verify.py --count-new 2>/dev/null | tail -1)
echo "new_today=$NEW"
if [ "${NEW:-0}" -gt 0 ] 2>/dev/null; then
  npm run build && npx vercel deploy --prod --yes
  $PY scripts/trend_verify.py --verify-images || echo "verify fail"
  $PY scripts/trend_verify.py --notify || true
fi

echo "=== $(date '+%F %T') trend done ==="
