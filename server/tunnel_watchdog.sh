#!/bin/bash
# Watchdog tunnel cloudflared: 60s/lần. Tunnel chết hoặc URL đổi → restart + cập nhật Firestore.
set -u
LOG=/tmp/cloudflared.log
URLFILE=/tmp/tunnel_url.txt
STAMP=/tmp/tunnel_watchdog.log

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

U=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -1)
if [ -z "$U" ]; then
  echo "$(now) no url in log -> restart" >>"$STAMP"
  pkill -f "cloudflared tunnel --url" 2>/dev/null
  exit 0
fi

CODE=$(curl -s -o /dev/null -m 8 -w '%{http_code}' "$U/health")
if [ "$CODE" != "200" ]; then
  echo "$(now) $U health=$CODE -> restart cloudflared" >>"$STAMP"
  pkill -f "cloudflared tunnel --url" 2>/dev/null
  exit 0
fi

OLD=$(cat "$URLFILE" 2>/dev/null || true)
if [ "$U" != "$OLD" ]; then
  echo "$U" >"$URLFILE"
  echo "$(now) url $OLD -> $U, ghi Firestore" >>"$STAMP"
  /usr/local/bin/node /Users/tan/tavy-korea/scripts/set_price_api_config.mjs >>/tmp/price-config.log 2>&1
fi

# log gọn: chỉ ghi khi có sự kiện
exit 0
