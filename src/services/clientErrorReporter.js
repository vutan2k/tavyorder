/**
 * Bắt lỗi runtime phía client và gửi về /api/clientError.
 * Mục tiêu: biết ngay khi trang sập (vd ErrorBoundary ở CartPage) thay vì chờ khách báo.
 * Chỉ chạy ở production, tối đa 10 lỗi khác nhau mỗi phiên.
 */
const MAX_UNIQUE = 10;
const sent = new Set();

function fingerprint(message, source) {
  return `${message}|${source}`.slice(0, 300);
}

function send(payload) {
  const fp = fingerprint(payload.message || '', payload.source || '');
  if (sent.has(fp) || sent.size >= MAX_UNIQUE) return;
  sent.add(fp);

  const body = JSON.stringify({
    message: String(payload.message || '').slice(0, 300),
    stack: String(payload.stack || '').slice(0, 2000),
    source: String(payload.source || '').slice(0, 300),
    line: payload.line || 0,
    column: payload.column || 0,
    path: location.pathname.slice(0, 200),
  });

  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/clientError', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/clientError', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }
  } catch {
    /* không để lỗi báo lỗi làm hỏng trang */
  }
}

export function initClientErrorReporter() {
  if (!import.meta.env.PROD) return;

  window.addEventListener('error', (e) => {
    send({
      message: e.message,
      stack: e.error?.stack,
      source: e.filename,
      line: e.lineno,
      column: e.colno,
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    send({
      message: r?.message || String(r),
      stack: r?.stack,
      source: 'unhandledrejection',
    });
  });
}

export function reportError(error, source = 'manual') {
  if (!import.meta.env.PROD) return;
  send({ message: error?.message || String(error), stack: error?.stack, source });
}
