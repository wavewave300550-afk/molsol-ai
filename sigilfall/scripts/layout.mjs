/**
 * Layout audit at realistic iPhone landscape sizes (with emulated notch / home-indicator
 * safe areas). For every screen it checks that each key control is
 *   - fully inside the safe viewport,
 *   - at least 32 px in both directions (touch target), and
 *   - actually tappable (elementFromPoint at its centre hits it, i.e. nothing covers it),
 * that content panels don't run under the top bar or the bottom navigation, and that
 * panels don't overlap each other. Screenshots are written for review.
 *
 *   node scripts/layout.mjs [--shots dir] [--only 568x320] [--url http://host:port/]
 */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const require = createRequire(import.meta.url);
let pw;
for (const p of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright'].filter(Boolean)) { try { pw = require(p); break; } catch { /* next */ } }
if (!pw) { console.error('Playwright not found'); process.exit(2); }

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const shotsDir = opt('--shots');
const only = opt('--only');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VIEWPORTS = [
  { name: 'iPhone SE', w: 568, h: 320, sal: 0, sar: 0, sab: 0 },
  { name: 'iPhone 8', w: 667, h: 375, sal: 0, sar: 0, sab: 0 },
  { name: 'iPhone 13 mini', w: 812, h: 375, sal: 44, sar: 44, sab: 21 },
  { name: 'iPhone 14', w: 844, h: 390, sal: 47, sar: 47, sab: 21 },
  { name: 'iPhone 15 Pro Max', w: 932, h: 430, sal: 59, sar: 59, sab: 21 },
].filter((v) => !only || `${v.w}x${v.h}` === only);

let server = null;
let base = opt('--url');
if (!base) {
  const { createServer } = await import('vite');
  server = await createServer({ root, logLevel: 'error', server: { port: 5298, strictPort: false, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  base = `http://127.0.0.1:${server.config.server.port}/`;
}
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
let checks = 0;

/** In-page audit of the current screen. */
async function audit(page, vp, screen, controls, o = {}) {
  await page.waitForTimeout(o.settle ?? 650);
  const res = await page.evaluate(({ controls, vp, o }) => {
    const out = [];
    const W = innerWidth, H = innerHeight;
    const safe = { l: vp.sal, t: 0, r: W - vp.sar, b: H - vp.sab };
    const vis = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.05 && r.width > 0 && r.height > 0; };
    if (!document.getElementById('audit-style')) {
      const st = document.createElement('style');
      st.id = 'audit-style';
      st.textContent = '.btn::after{display:none!important}';
      document.head.appendChild(st);
    }
    /** visible part of `r` after clipping by scrolling ancestors (null when scrolled out of view) */
    const clipRect = (e, r) => {
      let l = r.left, t = r.top, rr = r.right, b = r.bottom;
      for (let p = e.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) {
          const q = p.getBoundingClientRect();
          l = Math.max(l, q.left); t = Math.max(t, q.top); rr = Math.min(rr, q.right); b = Math.min(b, q.bottom);
        }
      }
      return rr - l > 1 && b - t > 1 ? { left: l, top: t, right: rr, bottom: b, width: rr - l, height: b - t, clipped: rr - l < r.width - 1 || b - t < r.height - 1 } : null;
    };
    let n = 0;
    for (const c of controls) {
      const els = [...document.querySelectorAll(c.sel)].filter(vis);
      if (!els.length) { if (!c.optional) out.push(`missing: ${c.sel}`); continue; }
      for (const e of c.all ? els : els.slice(0, 1)) {
        const full = e.getBoundingClientRect();
        const r = clipRect(e, full);
        if (!r) continue; // scrolled out of its list: reachable by scrolling
        n++;
        const label = `${c.sel}${els.length > 1 ? `[${els.indexOf(e)}]` : ''}`;
        if (r.left < safe.l - 1 || r.top < safe.t - 1 || r.right > safe.r + 1 || r.bottom > safe.b + 1) out.push(`outside safe area: ${label} (${Math.round(r.left)},${Math.round(r.top)})-(${Math.round(r.right)},${Math.round(r.bottom)})`);
        const min = c.min ?? 32;
        if (full.width < min - 0.5 || full.height < min - 0.5) out.push(`small target: ${label} ${Math.round(full.width)}x${Math.round(full.height)}`);
        if (!c.noHit && !e.disabled) {
          const x = Math.min(Math.max(r.left + r.width / 2, 0), W - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), H - 1);
          const hit = document.elementFromPoint(x, y);
          if (!hit || (hit !== e && !e.contains(hit))) out.push(`obstructed: ${label} covered by ${hit ? hit.tagName.toLowerCase() + '.' + [...hit.classList].join('.') : 'nothing'}`);
        }
        if (c.text !== false && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible') out.push(`clipped text: ${label}`);
      }
    }
    // content panels vs. the fixed chrome
    const shellOn = !!document.querySelector('.screen.shell:not(.hidden)') && !document.querySelector('.battle-hud, .formation, .vn, .reveal, .results');
    if (shellOn) {
      const dock = document.querySelector('.navbar .dock')?.getBoundingClientRect();
      const topItems = [...document.querySelectorAll('.topbar .acct, .topbar .cur, .topbar .icon-btn')].map((e) => e.getBoundingClientRect());
      const topB = Math.max(...topItems.map((r) => r.bottom));
      for (const p of document.querySelectorAll('.content .panel')) {
        if (!vis(p)) continue;
        const r = p.getBoundingClientRect();
        const nm = '.' + [...p.classList].join('.');
        if (dock && r.bottom > dock.top + 1) out.push(`panel under nav: ${nm} bottom ${Math.round(r.bottom)} > ${Math.round(dock.top)}`);
        if (r.top < topB - 1) out.push(`panel under top bar: ${nm}`);
        if (r.left < vp.sal - 1 || r.right > W - vp.sar + 1) out.push(`panel outside safe area: ${nm}`);
      }
      const ps = [...document.querySelectorAll('.content .panel')].filter(vis).map((p) => ({ p, r: p.getBoundingClientRect() }));
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i].r, b = ps[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2) out.push(`panels overlap: .${[...ps[i].p.classList].join('.')} / .${[...ps[j].p.classList].join('.')}`);
      }
    }
    // modal dialogs must fit
    for (const d of document.querySelectorAll('.modal-back .dialog')) {
      const r = d.getBoundingClientRect();
      if (r.top < -1 || r.bottom > H + 1 || r.left < vp.sal - 1 || r.right > W - vp.sar + 1) out.push(`dialog does not fit: ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return { out, n };
  }, { controls, vp, o });
  checks += res.n;
  for (const p of res.out) problems.push(`${vp.w}x${vp.h} ${screen}: ${p}`);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${vp.w}x${vp.h}-${screen}.png`) });
  console.log(`  ${screen.padEnd(22)} ${res.n} controls${res.out.length ? `  ✗ ${res.out.length} issue(s)` : '  ✓'}`);
  for (const p of res.out) console.log(`      - ${p}`);
}

const NAV = [{ sel: '.navbar .nav', all: true }, { sel: '.topbar [data-a=settings]' }];
const click = async (page, sel, wait = 700) => { await page.click(sel, { timeout: 10000 }); await page.waitForTimeout(wait); };

for (const vp of VIEWPORTS) {
  console.log(`${vp.name} ${vp.w}x${vp.h} (safe L${vp.sal} R${vp.sar} B${vp.sab})`);
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${vp.w}x${vp.h} pageerror: ${e.message}`));
  await page.goto(base);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 90000 });
  await page.evaluate((vp) => {
    const s = document.documentElement.style;
    s.setProperty('--sal', vp.sal + 'px'); s.setProperty('--sar', vp.sar + 'px'); s.setProperty('--sab', vp.sab + 'px');
    localStorage.clear();
  }, vp);
  await page.waitForTimeout(1600);
  await audit(page, vp, 'title', [{ sel: '.tap-start span', noHit: true, min: 20 }], { settle: 300 });
  await page.mouse.click(vp.w / 2, vp.h / 2);
  await page.waitForSelector('.screen.adventure');
  await page.waitForTimeout(900);
  // fresh save: the 1-1 stage panel opens on its own
  await audit(page, vp, 'adventure-stage', [...NAV, { sel: '.stage-panel [data-a=go]', min: 44 }, { sel: '.stage-panel [data-a=close]' }, { sel: '.adv-chapter [data-a=prev]', optional: true }]);
  await click(page, '.stage-panel [data-a=close]');
  await audit(page, vp, 'adventure-map', [...NAV, { sel: '.adv-foot [data-a=continue]', min: 44 }, { sel: '.adv-foot [data-a=story]' }, { sel: '.adventure .node', all: true, noHit: true }]);
  // give the save some progress so every screen has content
  await page.evaluate(() => {
    const g = window.sigilfall.game;
    for (const id of ['1-1', '1-2', '1-3', '1-4']) g.data.cleared[id] = 1;
    g.data.items.tome_s = 12; g.data.items.prism = 15; g.data.tower = 3; g.data.items.scroll = 3;
    g.touch();
    window.sigilfall.app.go('adventure');
  });
  await page.waitForTimeout(900);
  await click(page, '.adv-foot [data-a=continue]', 900);
  await audit(page, vp, 'adventure-stage-1-5', [{ sel: '.stage-panel [data-a=go]', min: 44 }]);
  await click(page, '.stage-panel [data-a=go]', 1400);
  if (await page.$('.vn .skip')) await click(page, '.vn .skip', 900);
  await page.waitForSelector('.screen.formation');
  await audit(page, vp, 'formation', [{ sel: '.formation [data-a=back]' }, { sel: '.formation [data-a=go]', min: 44 }, { sel: '.formation [data-a=autofill]' }, { sel: '.formation .slot', all: true, min: 34 }, { sel: '.formation .hcell', all: true }]);
  await click(page, '.formation [data-a=back]', 900);

  await click(page, '.navbar [data-s=characters]', 1300);
  for (const t of ['stats', 'skills', 'awaken', 'profile']) {
    await click(page, `.ch-detail [data-t=${t}]`, 400);
    await audit(page, vp, `characters-${t}`, [...NAV, { sel: '.ch-detail [data-t]', all: true }, { sel: '.ch-list [data-a=team]' }, { sel: '.ch-list [data-a=wheel]' }, { sel: '.ch-detail .p-foot .btn', optional: true }, { sel: '.ch-list .hcell', all: true, noHit: true }]);
  }
  await click(page, '.ch-list [data-a=wheel]', 600);
  await audit(page, vp, 'race-wheel', [{ sel: '.modal-back [data-a=close]' }]);
  await click(page, '.modal-back [data-a=close]', 500);
  await click(page, '.ch-list [data-a=team]', 1200);
  await audit(page, vp, 'edit-team', [{ sel: '.formation [data-a=go]', min: 44 }, { sel: '.formation [data-a=back]' }]);
  await click(page, '.formation [data-a=back]', 1000);

  await click(page, '.navbar [data-s=summon]', 1300);
  await audit(page, vp, 'summon', [...NAV, { sel: '.sum-panel [data-n="1"]', min: 44 }, { sel: '.sum-panel [data-n="10"]', min: 44 }, { sel: '.sum-panel [data-a=rates]' }]);
  await click(page, '.sum-panel [data-a=rates]', 600);
  await audit(page, vp, 'summon-rates', [{ sel: '.modal-back [data-a=close]' }]);
  await click(page, '.modal-back [data-a=close]', 400);
  await click(page, '.sum-panel [data-n="10"]', 400);
  await page.waitForSelector('.reveal', { timeout: 30000 });
  await page.mouse.click(vp.w / 2, 30);
  await page.waitForTimeout(700);
  await audit(page, vp, 'summon-reveal', [{ sel: '.reveal [data-a=ok]', min: 40 }, { sel: '.reveal [data-a=again]', min: 40 }, { sel: '.reveal .rcard', all: true, noHit: true, min: 24 }]);
  await click(page, '.reveal [data-a=ok]', 1200);

  await click(page, '.navbar [data-s=tower]', 1300);
  await audit(page, vp, 'tower', [...NAV, { sel: '.tw-panel [data-a=go]', min: 44 }, { sel: '.tw-list .tw-item', all: true, noHit: true }]);
  await click(page, '.tw-list .tw-item.done', 500);
  await audit(page, vp, 'tower-cleared-floor', [{ sel: '.tw-panel [data-a=jump]' }]);

  await click(page, '.navbar [data-s=inventory]', 1300);
  await click(page, '.screen.inventory [data-i=tome_s]', 400);
  await audit(page, vp, 'inventory', [...NAV, { sel: '.inventory [data-t]', all: true }, { sel: '.inventory .islot', all: true }, { sel: '.inventory [data-q="+"]' }, { sel: '.inventory [data-q=max]' }, { sel: '.inventory [data-u=use]' }]);
  await click(page, '.screen.inventory [data-i=starstone]', 400);
  await audit(page, vp, 'inventory-currency', [{ sel: '.inventory [data-go]' }]);

  await click(page, '.topbar [data-a=settings]', 600);
  for (const t of ['audio', 'battle', 'data', 'about']) {
    await click(page, `.modal-back [data-t=${t}]`, 300);
    await audit(page, vp, `settings-${t}`, [{ sel: '.modal-back [data-t]', all: true }, { sel: '.modal-back [data-a=close]' }, ...(t === 'data' ? [{ sel: '.modal-back [data-a=import]' }, { sel: '.modal-back [data-a=reset]' }] : []), ...(t === 'battle' ? [{ sel: '.modal-back [data-s=auto]' }] : [])]);
  }
  await click(page, '.modal-back [data-a=close]', 500);

  // story overlay
  await page.evaluate(() => { void window.sigilfall.app.story([{ who: 'kaito', text: 'Where am I? This sky... it is cracking like glass.' }, { who: 'system', text: '[SYSTEM] Sigilbearer recognised.' }]); });
  await page.waitForTimeout(1200);
  await audit(page, vp, 'dialogue', [{ sel: '.vn .skip' }, { sel: '.vn .box', noHit: true, text: false }]);
  await click(page, '.vn .skip', 600);

  // battle HUD with a boss on the field (pinned boss bar), then pause / retreat
  await page.evaluate(async () => {
    const { BattleController } = await import('/src/scenes/battle/battleController.ts');
    const app = window.sigilfall.app;
    const c = app.ctx;
    app.setShellVisible(false);
    const host = document.createElement('div');
    host.className = 'screen battle-host';
    document.getElementById('ui').appendChild(host);
    const heroes = c.game.data.team.map((id, slot) => (id ? { heroId: id, slot, level: c.game.level, stars: 0 } : null)).filter(Boolean);
    const e = (enemyId, slot) => ({ enemyId, slot, level: 6, mult: 1 });
    const ctrl = new BattleController(c.stage, c.portraits, host, {
      title: '<span class="num">1-6</span> · Layout Check', theme: 'cinder', heroes,
      waves: [[e('pyraxis', 0), e('ember_wyrmling', 1), e('kobold_flamecaller', 2), e('magma_brute', 3), e('kobold_flamecaller', 4)]],
      seed: 7, music: 'boss', auto: false, speed: 1,
    });
    window.__battle = { ctrl, host, run: ctrl.run() };
  });
  await page.waitForSelector('.battle-hud .hcard', { timeout: 30000 });
  await page.waitForTimeout(4500);
  await audit(page, vp, 'battle', [{ sel: '.battle-hud .hcard', all: true, min: 40 }, { sel: '.bh-btn.auto', min: 40 }, { sel: '.bh-btn.speed', min: 40 }, { sel: '.bh-pause' }, { sel: '.ubar.boss', noHit: true, text: false }, { sel: '.bh-order', noHit: true, text: false }]);
  await page.click('.bh-pause');
  await page.waitForTimeout(500);
  await audit(page, vp, 'battle-pause', [{ sel: '[data-a=resume]', min: 44 }, { sel: '[data-a=retreat]' }]);
  await page.click('[data-a=retreat]');
  await page.evaluate(async () => {
    const b = window.__battle;
    await b.run;
    b.ctrl.dispose();
    b.host.remove();
    window.sigilfall.app.setShellVisible(true);
    window.sigilfall.app.go('tower');
  });
  await page.waitForTimeout(800);

  // results (rendered directly from the module)
  for (const won of [true, false]) {
    await page.evaluate(async (won) => {
      const m = await import('/src/ui/screens/results.ts');
      const app = window.sigilfall.app;
      const host = document.createElement('div');
      host.className = 'screen results-test';
      document.getElementById('ui').appendChild(host);
      app.setShellVisible(false);
      const stage = (await import('/src/data/campaign.ts')).getStage('1-5');
      window.__res = m.showResults(app.ctx, host, { won, target: { kind: 'stage', stage }, hasNext: true, reward: won ? { exp: 1450, gold: 2600, starstone: 120, scroll: 1, prism: 5, hero: 'yuren', firstClear: true, levelBefore: 4, levelAfter: 5 } : null });
    }, won);
    await page.waitForTimeout(1200);
    await audit(page, vp, won ? 'results-victory' : 'results-defeat', [{ sel: '.results [data-a]', all: true, min: 40 }]);
    await page.evaluate(() => { document.querySelector('.results [data-a=menu]').click(); document.querySelector('.results-test')?.remove(); window.sigilfall.app.setShellVisible(true); });
  }
  await ctx.close();
}

await browser.close();
if (server) await server.close();
console.log(`\n${checks} control checks across ${VIEWPORTS.length} viewport(s).`);
if (problems.length) {
  console.log(`${problems.length} layout problem(s):`);
  for (const p of problems) console.log('  - ' + p);
  process.exit(1);
}
console.log('No layout problems found.');
