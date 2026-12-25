#!/bin/bash
# Quick tunnel wrapper: giữ cloudflared sống, cập nhật Firestore khi URL đổi.
set -u
cd /Users/tan/tavy-korea || exit 1
LOG=/tmp/cloudflared.log
: > "$LOG"

/Users/tan/bin/cloudflared tunnel --url http://127.0.0.1:8787 --no-autoupdate >> "$LOG" 2>&1 &
CF=$!

U=""
for _ in $(seq 1 40); do
  # log banner wrap URL ở 80 cột → bỏ newline trước khi grep, nếu không sẽ cắt cụt domain
  U=$(tr -d '\r\n' < "$LOG" | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1)
  [ -n "$U" ] && break
  sleep 1
done

if [ -n "$U" ]; then
  # Quick tunnel: curl trực tiếp từ máy này hay fail (hairpin), nên KHÔNG gate theo health local.
  # Ghi URL + config ngay; monitor sẽ xác minh qua proxy Vercel và sửa nếu lệch.
  echo "$U" > /tmp/tunnel_url.txt
  WROTE=""
  for _ in 1 2 3; do
    if /usr/local/bin/node scripts/set_price_api_config.mjs >> /tmp/price-config.log 2>&1; then WROTE=1; break; fi
    sleep 3
  done
  [ -n "$WROTE" ] || echo "$(date '+%F %T') FAIL write priceApi config for $U" >> /tmp/price-config.log
else
  echo "$(date '+%F %T') không bắt được URL tunnel trong 40s" >> /tmp/price-config.log
fi

wait $CF
