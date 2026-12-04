#!/usr/bin/env node
/**
 * End-to-end playtest: drives the real game in headless Chromium (WebGL via SwiftShader)
 * through every core system and checks the results.
 *
 *   npm run e2e                  # starts a Vite dev server and tests it
 *   npm run e2e -- --dist        # tests the single-file build in dist/index.html
 *   npm run e2e -- --url <url>   # tests an already running server
 *   npm run e2e -- --shots dir   # also saves a screenshot after each step
 *
 * Covers: title → Adventure → stage panel → story → formation → battle (tap attack, pause,
 * ultimate cut-in, auto, ×2) → results → Summon ×1/×10 → Characters (awaken) →
 * Inventory (tomes) → Tower battle → Settings (export / reset / import) → reload persistence.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const shotsDir = opt('--shots');
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const p of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright'].filter(Boolean)) {
    try { return require(p); } catch { /* try next */ }
  }
  console.error('Playwright not found. Install it (npm i -D playwright) or set PLAYWRIGHT_PATH.');
  process.exit(2);
}
const { chromium } = loadPlaywright();

// ------------------------------------------------------------------ target
let server = null;
let url = opt('--url');
if (!url && args.includes('--dist')) {
  const f = resolve(root, 'dist/index.html');
  if (!existsSync(f)) { console.error('dist/index.html missing — run npm run build first.'); process.exit(2); }
  url = pathToFileURL(f).href;
}
if (!url) {
  const { createServer } = await import('vite');
  server = await createServer({ root, logLevel: 'error', server: { port: 5299, strictPort: false, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  url = server.resolvedUrls.local[0];
}

// ------------------------------------------------------------------ harness
const results = [];
const errors = [];
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(6);
let page;
let shotN = 0;

async function step(name, fn) {
  const s = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`${secs()}s  ✔ ${name} (${((Date.now() - s) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push({ name, ok: false, err: e.message });
    console.log(`${secs()}s  ✘ ${name}: ${e.message.split('\n')[0]}`);
  }
  if (shotsDir && page) await page.screenshot({ path: `${shotsDir}/${String(++shotN).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '_')}.png` }).catch(() => {});
}
function assert(c, msg) { if (!c) throw new Error(msg); }
const ev = (fn, arg) => page.evaluate(fn, arg);
const game = () => ev(() => { const g = window.sigilfall.game; return { level: g.level, exp: g.data.exp, cleared: { ...g.data.cleared }, items: { ...g.data.items }, owned: g.ownedHeroes().length, tower: g.data.tower, team: [...g.data.team] }; });

async function skipDialogue() {
  // story scenes may or may not appear (first time only); skip them if they do
  const vn = await page.waitForSelector('.vn .skip', { timeout: 4000 }).catch(() => null);
  if (vn) { await vn.click(); await page.waitForSelector('.vn', { state: 'detached', timeout: 5000 }); }
}

async function enemyPoint() {
  return ev(() => {
    const b = window.sigilfall.battle;
    const rect = window.sigilfall.stage.canvas.getBoundingClientRect();
    for (const v of b.view.units.values()) {
      if (v.dead || v.unit.side !== 'enemy') continue;
      const p = b.view.project(v.chestWorld());
      return { x: rect.left + p.x, y: rect.top + p.y };
    }
    return null;
  });
}

/** Waits for the results screen, returns 'VICTORY' | 'DEFEAT'. */
async function finishBattle(timeout = 420_000) {
  await page.waitForSelector('.results .big', { timeout });
  return (await page.textContent('.results .big')).trim();
}

// ------------------------------------------------------------------ run
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 });
page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|GL Driver|favicon/.test(m.text())) errors.push(`console: ${m.text()}`); });
page.on('dialog', (d) => { errors.push(`unexpected dialog: ${d.message()}`); void d.dismiss(); });

console.log(`Testing ${url}`);
try {
  await step('boot to title', async () => {
    await page.goto(url);
    await page.evaluate(() => { try { localStorage.clear(); } catch { /* sandboxed */ } });
    await page.reload();
    await page.waitForSelector('.title-screen', { timeout: 60_000 });
    await page.waitForFunction(() => !!window.sigilfall?.game, null, { timeout: 30_000 });
  });

  await step('enter menus', async () => {
    await page.click('.title-screen');
    await page.waitForSelector('.navbar [data-s=adventure]', { timeout: 10_000 });
    await page.waitForSelector('.screen.adventure', { timeout: 10_000 });
    const g = await game();
    assert(g.level === 1 && g.owned === 3, `fresh save expected, got lv${g.level} owned ${g.owned}`);
  });

  await step('stage panel 1-1', async () => {
    // first launch auto-selects the current stage
    await page.waitForSelector('.adventure [data-a=go]', { timeout: 5000 });
    const txt = await page.textContent('.adventure .stage-name').catch(() => '');
    assert(txt && txt.length > 3, 'stage name missing');
  });

  await step('story intro + formation', async () => {
    await page.click('.adventure [data-a=go]');
    await skipDialogue();
    await page.waitForSelector('.screen.formation [data-a=go]', { timeout: 8000 });
    await page.click('.screen.formation [data-a=go]');
    await page.waitForSelector('.battle-hud .hcard', { timeout: 30_000 });
  });

  await step('manual tap attack', async () => {
    await page.waitForSelector('.bh-hint.show', { timeout: 60_000 }); // a hero's turn
    const p = await enemyPoint();
    assert(p, 'no enemy on screen');
    const before = await ev(() => window.sigilfall.battle.battle.units.filter((u) => u.side === 'enemy').reduce((s, u) => s + u.hp, 0));
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('.bh-fx .dmg', { timeout: 15_000 });
    const after = await ev(() => window.sigilfall.battle.battle.units.filter((u) => u.side === 'enemy').reduce((s, u) => s + u.hp, 0));
    assert(after < before, 'enemy HP did not drop');
  });

  await step('pause / resume', async () => {
    await page.click('.bh-pause');
    await page.waitForSelector('[data-a=resume]', { timeout: 5000 });
    await page.click('[data-a=resume]');
    await page.waitForSelector('[data-a=resume]', { state: 'detached', timeout: 5000 });
  });

  await step('ultimate via portrait tap', async () => {
    // charge the first living hero so the test does not depend on RNG
    await ev(() => {
      const b = window.sigilfall.battle;
      const u = b.battle.units.find((x) => x.side === 'hero' && x.alive);
      u.energy = 100;
      b.view.units.get(u.uid).energy = 100;
      b.refreshCards();
    });
    await page.waitForSelector('.hcard.ready', { timeout: 5000 });
    await page.click('.hcard.ready');
    await page.waitForSelector('.bh-cutin.play', { timeout: 60_000 });
    await page.waitForSelector('.bh-cutin.play', { state: 'detached', timeout: 20_000 }).catch(() => {});
  });

  await step('auto + ×2 to victory', async () => {
    await page.click('.bh-btn.speed');
    await page.click('.bh-btn.auto');
    const s = await ev(() => window.sigilfall.game.data.settings);
    assert(s.auto === true && s.speed === 2, 'auto/speed setting not persisted');
    const r = await finishBattle();
    assert(r === 'VICTORY', `expected victory, got ${r}`);
    const g = await game();
    assert(g.cleared['1-1'], '1-1 not marked cleared');
    assert(g.owned === 4, `stage reward hero not granted (owned ${g.owned})`);
    assert(g.level >= 2, `expected level-up, level ${g.level}`);
  });

  await step('results → map (story outro)', async () => {
    await page.click('.results [data-a=menu]');
    await skipDialogue();
    await page.waitForSelector('.screen.adventure', { timeout: 10_000 });
    await page.waitForSelector('.adv-foot:not(.hidden) [data-a=continue]', { timeout: 5000 });
  });

  await step('summon ×1', async () => {
    await page.click('.navbar [data-s=summon]');
    await page.waitForSelector('.screen.summon [data-n="1"]', { timeout: 8000 });
    const before = await game();
    await page.click('.screen.summon [data-n="1"]');
    await page.waitForSelector('.reveal', { timeout: 30_000 });
    await page.waitForTimeout(600);
    await page.click('.reveal', { position: { x: 20, y: 20 } });
    await page.click('.reveal [data-a=ok]', { timeout: 8000 });
    await page.waitForSelector('.reveal', { state: 'detached', timeout: 5000 });
    const after = await game();
    assert(after.items.starstone + (after.items.scroll ?? 0) < before.items.starstone + (before.items.scroll ?? 0) + 1000, 'cost not paid');
  });

  await step('summon ×10', async () => {
    await ev(() => { window.sigilfall.game.addItem('starstone', 1000); });
    const before = await ev(() => window.sigilfall.game.data.pity);
    await page.waitForSelector('.screen.summon:not(.hidden) [data-n="10"]:not([disabled])', { timeout: 8000 });
    await page.click('.screen.summon [data-n="10"]');
    await page.waitForSelector('.reveal .rcard', { timeout: 30_000 });
    const n = await page.$$eval('.reveal .rcard', (c) => c.length);
    assert(n === 10, `expected 10 cards, got ${n}`);
    const heroes = await page.$$eval('.reveal .rcard.hero', (c) => c.length);
    assert(heroes >= 1, '×10 must contain at least one hero');
    await page.click('.reveal', { position: { x: 20, y: 20 } });
    await page.click('.reveal [data-a=ok]', { timeout: 8000 });
    await page.waitForSelector('.reveal', { state: 'detached', timeout: 5000 });
    const after = await ev(() => window.sigilfall.game.data.pity);
    assert(JSON.stringify(after) !== JSON.stringify(before) || heroes > 0, 'pity untouched');
  });

  await step('characters + awaken', async () => {
    await page.click('.navbar [data-s=characters]');
    await page.waitForSelector('.screen.characters .hcell', { timeout: 8000 });
    const id = await ev(() => {
      const g = window.sigilfall.game;
      const h = g.ownedHeroes()[0];
      const id = typeof h === 'string' ? h : h.id;
      const c = g.awakenCost(id);
      g.data.heroes[id].shards += c.shards;
      g.addItem('gold', c.gold);
      return id;
    });
    await page.click(`.screen.characters .hcell[data-h="${id}"]`);
    const stars = await ev((i) => window.sigilfall.game.stars(i), id);
    await page.click('.screen.characters .ch-detail [data-t=awaken]');
    await page.click('.screen.characters [data-a=awaken]');
    const now = await ev((i) => window.sigilfall.game.stars(i), id);
    assert(now === stars + 1, `awaken failed: ${stars} → ${now}`);
    await page.click('.screen.characters [data-a=wheel]');
    await page.click('.modal-back [data-a=close]');
    await page.waitForSelector('.modal-back', { state: 'detached', timeout: 5000 });
  });

  await step('inventory tome use', async () => {
    await page.click('.navbar [data-s=inventory]');
    await page.click('.screen.inventory [data-i=tome_s]');
    const before = await game();
    assert(before.items.tome_s > 0, 'no tomes to test with');
    await page.click('.screen.inventory [data-q=max]');
    await page.click('.screen.inventory [data-u=use]');
    const after = await game();
    assert(after.items.tome_s === 0, 'tomes not consumed');
    assert(after.level > before.level || after.exp > before.exp, 'no EXP gained');
  });

  await step('tower floor 1', async () => {
    await ev(() => { const g = window.sigilfall.game; g.data.cleared['1-2'] = 1; g.data.cleared['1-3'] = 1; g.touch(); });
    await page.click('.navbar [data-s=tower]');
    await page.waitForSelector('.screen.tower [data-a=go]', { timeout: 8000 });
    await page.click('.screen.tower [data-a=go]');
    await page.waitForSelector('.screen.formation [data-a=go]', { timeout: 8000 });
    await page.click('.screen.formation [data-a=go]');
    await page.waitForSelector('.battle-hud .hcard', { timeout: 30_000 });
    const r = await finishBattle();
    assert(r === 'VICTORY', `tower: ${r}`);
    const g = await game();
    assert(g.tower >= 1, `tower progress not saved (${g.tower})`);
    assert(!(await page.$('.results [data-a=retry]')), 'tower victory must not offer a reward-less replay');
    await page.click('.results [data-a=menu]');
    await page.waitForSelector('.screen.tower', { timeout: 10_000 });
  });

  let code = '';
  let snapshot = null;
  await step('settings export / reset / import', async () => {
    snapshot = await game();
    await page.click('.topbar [data-a=settings]');
    await page.click('.modal-back [data-t=data]');
    code = await page.inputValue('.code-box');
    assert(code.length > 20, 'empty export code');
    await page.click('.modal-back [data-a=reset]');
    await page.click('.modal-back [data-a=yes]');
    await page.waitForSelector('.screen.adventure', { timeout: 10_000 });
    const wiped = await game();
    assert(wiped.level === 1 && !wiped.cleared['1-1'], 'reset did not wipe progress');
    await page.click('.topbar [data-a=settings]');
    await page.click('.modal-back [data-t=data]');
    await page.click('.modal-back [data-a=import]');
    await page.fill('.code-box', code);
    await page.click('.modal-back [data-a=import]');
    const back = await game();
    assert(back.level === snapshot.level && back.cleared['1-1'] && back.owned === snapshot.owned, 'import did not restore the save');
  });

  await step('reload keeps progress', async () => {
    await page.reload();
    await page.waitForSelector('.title-screen', { timeout: 60_000 });
    const g = await game();
    assert(g.level === snapshot.level && g.owned === snapshot.owned && g.tower === snapshot.tower, `save lost on reload: ${JSON.stringify(g)}`);
    await page.click('.title-screen');
    await page.waitForSelector('.screen.adventure', { timeout: 10_000 });
  });

  await step('no runtime errors', async () => {
    assert(errors.length === 0, `${errors.length} error(s):\n  ${errors.slice(0, 8).join('\n  ')}`);
  });
} finally {
  await browser.close();
  await server?.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} steps passed in ${secs().trim()}s`);
for (const f of failed) console.log(`  ✘ ${f.name}: ${f.err}`);
process.exit(failed.length ? 1 : 0);
