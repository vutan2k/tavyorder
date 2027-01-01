/**
 * Scraper lib dùng chung cho price-api và price-sync.
 * OY: curl_cffi — 1 worker Python giữ session ấm (spawn mỗi SKU = 429), gap 2s, hàng đợi ưu tiên.
 * Mall: Playwright Chromium — client-side render, ~4s/trang. Giá đọc từ .pd-price__info--number.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const OY_SCRIPT = new URL('../../scripts/oy_price_fetch.py', import.meta.url).pathname;
export const CHROME_PATH = '/Users/tan/Library/Caches/ms-playwright/chromium-1223/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

// ---------- OY ----------
const OY_GAP_MS = Number(process.env.OY_GAP_MS || 2000);
const OY_REQ_TIMEOUT_MS = Number(process.env.OY_REQ_TIMEOUT_MS || 180000);
let oyWorker = null;
let oyCurrent = null;
let oySeq = 0;
const oyQueue = [];
export let oyStats = { requests: 0, ok: 0, rateLimited: 0, discontinued: 0, lastStatus: null, restarts: 0, cooldowns: 0 };
// 429 liên tiếp qua nhiều session khác nhau = IP/session đang bị Akamai chặn diện rộng
// → nghỉ toàn cục thay vì bắn tiếp (mỗi lần bắn chỉ tạo thêm 429).
let oyConsec429 = 0;
let oyCooldownUntil = 0;
let oyCooldownTimer = null;
const OY_COOLDOWN_MS = Number(process.env.OY_COOLDOWN_MS || 15 * 60 * 1000);

function killWorker(reason) {
  const st = oyWorker;
  oyWorker = null;
  if (!st) return;
  st.dead = true;
  try { st.child.kill('SIGKILL'); } catch {}
  if (oyCurrent) {
    const job = oyCurrent; oyCurrent = null;
    clearTimeout(job.timer);
    job.resolve({ ok: false, error: reason, goodsNo: job.goodsNo });
  }
}

function onLine(line) {
  const job = oyCurrent;
  oyCurrent = null;
  if (!job) return;
  clearTimeout(job.timer);
  let data;
  try { data = JSON.parse(line); } catch { data = { ok: false, error: 'bad_json' }; }
  job.resolve(data);
  pump();
}

function startOyWorker() {
  const child = spawn('python3', [OY_SCRIPT, '--batch'], {
    env: { ...process.env, PYTHONPATH: '', OY_GAP_MS: String(OY_GAP_MS) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const st = { child, buf: '', dead: false, tail: '' };
  child.stdout.on('data', (c) => {
    st.buf += c.toString();
    let i;
    while ((i = st.buf.indexOf('\n')) >= 0) {
      const line = st.buf.slice(0, i).trim();
      st.buf = st.buf.slice(i + 1);
      if (line) onLine(line);
    }
  });
  child.stderr.on('data', (c) => { st.tail = (st.tail + c.toString()).slice(-400); });
  const die = () => {
    if (st.dead) return;
    st.dead = true;
    if (oyWorker === st) oyWorker = null;
    oyStats.restarts++;
    if (oyCurrent) {
      const job = oyCurrent; oyCurrent = null;
      clearTimeout(job.timer);
      job.resolve({ ok: false, error: 'worker_exit', goodsNo: job.goodsNo });
      pump();
    }
  };
  child.on('exit', die);
  child.on('error', die);
  return st;
}

function pump() {
  if (oyCurrent || !oyQueue.length) return;
  const wait = oyCooldownUntil - Date.now();
  if (wait > 0) {
    if (!oyCooldownTimer) {
      oyCooldownTimer = setTimeout(() => { oyCooldownTimer = null; pump(); }, wait);
      oyCooldownTimer.unref?.();
    }
    return;
  }
  if (!oyWorker || oyWorker.dead) oyWorker = startOyWorker();
  // ưu tiên khách (prio 1) trước sweep (prio 0), FIFO trong cùng mức
  oyQueue.sort((a, b) => (b.prio - a.prio) || (a.seq - b.seq));
  const job = oyQueue.shift();
  oyCurrent = job;
  job.timer = setTimeout(() => {
    console.warn(`[oy] timeout ${job.goodsNo} → restart worker`);
    killWorker('timeout');
    pump();
  }, OY_REQ_TIMEOUT_MS);
  try {
    const payload = job.mode === 'search'
      ? JSON.stringify({ g: job.goodsNo, m: 'search' })
      : job.goodsNo;
    oyWorker.child.stdin.write(`${payload}\n`);
  }
  catch {
    clearTimeout(job.timer);
    oyCurrent = null;
    job.resolve({ ok: false, error: 'stdin_closed', goodsNo: job.goodsNo });
    pump();
  }
}

export function fetchOY(goodsNo, { priority = 0, mode = 'detail' } = {}) {
  return new Promise((resolve) => {
    oyQueue.push({ goodsNo, mode, resolve, prio: priority, seq: oySeq++, timer: null });
    pump();
  }).then((r) => {
    oyStats.requests++;
    oyStats.lastStatus = r.status ?? null;
    if (r.ok) { oyStats.ok++; oyConsec429 = 0; }
    if (r.status === 429 || r.error === 'rate_limited') {
      oyStats.rateLimited++;
      oyConsec429++;
      if (oyConsec429 >= 3) {
        oyCooldownUntil = Date.now() + OY_COOLDOWN_MS;
        oyStats.cooldowns++;
        oyConsec429 = 0;
        console.warn(`[oy] ${OY_COOLDOWN_MS / 60000} phút cooldown sau 3 lần 429 liên tiếp`);
      }
    }
    if (r.error === 'discontinued') oyStats.discontinued++;
    return { ...r, goodsNo };
  });
}

export function oyWorkerInfo() {
  return {
    alive: Boolean(oyWorker && !oyWorker.dead), pid: oyWorker?.child?.pid ?? null,
    gapMs: OY_GAP_MS, queue: oyQueue.length, busy: Boolean(oyCurrent), ...oyStats,
    cooldownSec: Math.max(0, Math.round((oyCooldownUntil - Date.now()) / 1000)),
  };
}

export function closeOyWorker() {
  oyQueue.length = 0;
  killWorker('shutdown');
}

// ---------- Mall ----------
let browserPromise = null;
export function getBrowser() {
  if (!browserPromise) browserPromise = chromium.launch({ headless: true, executablePath: CHROME_PATH });
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) { const b = await browserPromise; browserPromise = null; await b.close().catch(() => {}); }
}

export async function fetchMall(url) {
  const t0 = Date.now();
  let ctx;
  try {
    const browser = await getBrowser();
    ctx = await browser.newContext({
      locale: 'ko-KR',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2500);
    const data = await page.evaluate(() => {
      const block = [...document.querySelectorAll('[class*="pd-price"]')].map((e) => e.innerText || '').join('\n');
      const body = document.body.innerText || '';
      // .pd-price__info--number chứa: "할인률\n12%", "판매가\n169,360원", "할인전 가격\n194,000"
      const sale = block.match(/판매가\s*([0-9][0-9,]*)\s*원?/) || body.match(/판매가\s*([0-9][0-9,]*)\s*원/);
      const orig = block.match(/할인전\s*가격\s*([0-9][0-9,]*)/) || body.match(/할인전\s*가격\s*([0-9][0-9,]*)/);
      return {
        price: sale ? Number(sale[1].replace(/,/g, '')) : null,
        originPrice: orig ? Number(orig[1].replace(/,/g, '')) : null,
        title: (document.title || '').replace(/\s*:\s*롯데ON$/, '').slice(0, 90),
        soldOut: /일시품절|품절|SOLD\s*OUT/i.test(block.slice(0, 400)) || /일시품절|SOLD\s*OUT/i.test(body.slice(0, 3000)),
      };
    });
    const ok = data.price != null;
    return {
      ok, source: 'lotteon', priceKrw: data.price, originPriceKrw: data.originPrice,
      soldOut: ok ? data.soldOut : false, title: data.title, url, ms: Date.now() - t0,
      ...(ok ? {} : { error: 'price_not_found' }),
    };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 150), url, ms: Date.now() - t0 };
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
}
