/**
 * Nhận lỗi runtime từ client và cảnh báo Telegram (chống spam theo fingerprint).
 * Không phụ thuộc Firestore/rules: chỉ Telegram + log Vercel, để không thêm điểm hỏng.
 * Luôn trả 204 cho client.
 */

const hits = new Map();        // ip -> { count, resetAt }
const lastAlert = new Map();   // fingerprint -> ts
let lastGlobalAlert = 0;

const WINDOW_MS = 60_000;
const MAX_PER_IP = 5;
const PER_FP_MS = 30 * 60_000;
const GLOBAL_MS = 5 * 60_000;

function rateLimited(ip) {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now > rec.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_PER_IP;
}

function fpOf(message, path) {
  let h = 0;
  const s = `${message}|${path}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
}

async function alertTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  }).catch((e) => ({ ok: false, status: 0, err: e.message }));
  if (!r.ok) console.error('[clientError] telegram_failed', r.status, (r.err || 'bad_response'));
  else console.log('[clientError] telegram_sent');
  return Boolean(r.ok);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  if (raw.length > 10_000) return res.status(413).end();

  let p = {};
  try {
    p = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return res.status(204).end();
  }

  const clamp = (v, n) => String(v ?? '').slice(0, n);
  const message = clamp(p.message, 300).trim();
  if (!message) return res.status(204).end();

  const path = clamp(p.path, 200);
  const source = clamp(p.source, 200);
  const stackHead = clamp(p.stack, 600).split('\n').slice(0, 4).join('\n');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';

  console.error('[clientError]', JSON.stringify({ message, path, source, ip, ua: clamp(req.headers['user-agent'], 200) }));

  try {
    if (!rateLimited(ip)) {
      const fp = fpOf(message, path);
      const now = Date.now();
      const cooled = now - (lastAlert.get(fp) || 0) > PER_FP_MS;
      if (cooled && now - lastGlobalAlert > GLOBAL_MS) {
        const sent = await alertTelegram(
          `🐞 <b>Lỗi trên web</b>\n<code>${message.replace(/[<>&]/g, '')}</code>\nTrang: ${path || '/'}\n${source ? `Nguồn: ${source}\n` : ''}${stackHead ? `<pre>${stackHead.replace(/[<>&]/g, '')}</pre>` : ''}`
        );
        if (sent) {
          lastAlert.set(fp, now);
          lastGlobalAlert = now;
        }
      }
    }
  } catch {
    /* im lặng */
  }

  return res.status(204).end();
}
