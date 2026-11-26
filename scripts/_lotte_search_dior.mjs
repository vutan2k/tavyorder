import { chromium } from 'playwright';

const CHROME = '/Users/tan/Library/Caches/ms-playwright/chromium-1223/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const q = encodeURIComponent('디올 백스테이지 글로우 팔레트');
const b = await chromium.launch({ headless: true, executablePath: CHROME });
const ctx = await b.newContext({ locale: 'ko-KR' });
const p = await ctx.newPage();
await p.goto(`https://www.lotteon.com/search/search/search.ecn?render=search&platform=pc&q=${q}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForTimeout(4000);
const items = await p.evaluate(() => {
  const out = [];
  document.querySelectorAll('a[href*="/p/product/"]').forEach(a => {
    const t = (a.innerText || '').replace(/\s+/g, ' ').trim();
    if (t.length > 8 && !out.some(o => o.href === a.href)) out.push({ href: a.href.split('?')[0], title: t.slice(0, 90) });
  });
  return out.slice(0, 12);
});
console.log(JSON.stringify(items, null, 1));
await b.close();
