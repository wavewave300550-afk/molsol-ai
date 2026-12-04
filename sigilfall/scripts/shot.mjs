// usage: node scripts/shot.mjs <url> <out.png> [w] [h] [waitMs]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let pw;
for (const p of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright'].filter(Boolean)) { try { pw = require(p); break; } catch { /* next */ } }
if (!pw) { console.error('Playwright not found (npm i -D playwright or set PLAYWRIGHT_PATH)'); process.exit(2); }
const { chromium } = pw;
const [url, out, w = '1600', h = '700', wait = '1500'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const seen = new Map();
page.on('console', (m) => {
  if (m.type() !== 'error' && m.type() !== 'warning') return;
  const t = m.text();
  if (/GPU stall|GL Driver Message/.test(t)) return;
  const n = (seen.get(t) ?? 0) + 1;
  seen.set(t, n);
  if (n === 1) console.log('[console]', m.type(), t.slice(0, 600));
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url);
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
await browser.close();
