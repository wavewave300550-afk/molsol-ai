#!/usr/bin/env node
/**
 * Verifies the synthesized audio module (src/audio) in real Chromium via Playwright.
 *
 *  1. Bundles src/audio with Vite (library mode, IIFE) into a temp dir.
 *  2. Offline-renders EVERY SfxName (asserting the required set exists) and an excerpt of EVERY
 *     MusicTrack through the real master chain and measures, per render: peak, RMS, crest factor,
 *     K-weighted loudness (BS.1770 momentary max / integrated LUFS), spectral centroid, source
 *     nodes created and render speed. Fails on silence, clipping (peak > 1.0), NaN, exceptions,
 *     tails that do not decay, UI sounds that are not >= 8 dB quieter than combat hits, a voice
 *     limiter that lets spam clip, and invalid song notation. Full mode also renders every loop
 *     past its seam and compares the level across the seam (intro-aware: the loop returns to the
 *     end of the intro, not to bar 0).
 *  3. Exercises the live `audio` singleton: no AudioContext before unlock(), calls before unlock
 *     don't throw, unlock via a real click, rapid-fire SFX spam, music crossfades, suspend /
 *     visibility handling, and the "no Web Audio at all" fallback.
 *
 * Usage: node scripts/audio-check.mjs [--quick] [--wav <dir>]
 *   --quick      skip the full-loop music renders
 *   --wav <dir>  also write every render as a 16-bit WAV file (for auditioning)
 * Env: AUDIO_CHECK_TMP=<dir> to choose the temp build dir.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const quick = args.includes('--quick');
const wavIdx = args.indexOf('--wav');
const wavDir = wavIdx >= 0 ? path.resolve(args[wavIdx + 1] ?? 'audio-wav') : null;

/** Every SfxName the game may call: the check fails if any is missing. */
const REQUIRED_SFX = [
  // UI
  'tap', 'select', 'tab', 'confirm', 'back', 'error', 'coin', 'panelOpen', 'panelClose', 'sparkle', 'footstep',
  'turnStart', 'reward', 'levelUp', 'unlock', 'rarityUp',
  // combat
  'whoosh', 'swing', 'slash', 'hit', 'heavyHit', 'crit', 'impact', 'arrow', 'finisher', 'magicCast', 'magicHit',
  'charge', 'beam', 'explosion', 'shatter', 'portal', 'pillar', 'fire', 'thunder', 'dark', 'holy', 'ice', 'rift',
  'heal', 'shield', 'buff', 'debuff', 'death', 'stun', 'advantage', 'ultReady', 'slowmo', 'cutIn', 'ultimateBoom',
  'victory', 'defeat',
  // summon
  'summonCharge', 'summonBurst', 'reveal', 'revealSSR',
];
const REQUIRED_TRACKS = ['title', 'adventure', 'battle', 'boss', 'tower', 'summon'];
/** "Physical hit" reference set for the UI-vs-combat balance check. */
const HIT_SET = ['hit', 'heavyHit', 'crit', 'slash', 'impact'];
/** UI sounds must be at least this much quieter (dB, both RMS and LUFS) than the mean hit. */
const UI_MARGIN_DB = 8;
const SFX_WINDOW_S = 8;

function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
    try {
      return require(name);
    } catch {
      /* try next */
    }
  }
  throw new Error('playwright is not installed (npm i -D playwright)');
}

const tmp = process.env.AUDIO_CHECK_TMP
  ? path.resolve(process.env.AUDIO_CHECK_TMP)
  : fs.mkdtempSync(path.join(os.tmpdir(), 'sigilfall-audio-check-'));
fs.mkdirSync(tmp, { recursive: true });

// ------------------------------------------------------------------------------------------- build
const entry = path.join(tmp, 'entry.ts');
const audioDir = path.join(root, 'src', 'audio').split(path.sep).join('/');
fs.writeFileSync(
  entry,
  `export { audio } from '${audioDir}/audio.ts';\nexport * from '${audioDir}/offline.ts';\n`,
);
const outDir = path.join(tmp, 'dist');
const t0 = Date.now();
await build({
  configFile: false,
  root,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    minify: false,
    target: 'es2020',
    lib: { entry, formats: ['iife'], name: 'SigilfallAudio', fileName: () => 'audio-check.js' },
  },
});
const bundlePath = fs.readdirSync(outDir).find((f) => f.endsWith('.js'));
if (!bundlePath) throw new Error('bundle not produced');
const bundle = fs.readFileSync(path.join(outDir, bundlePath), 'utf8');
console.log(`bundled src/audio (${(bundle.length / 1024).toFixed(1)} KiB) in ${Date.now() - t0} ms -> ${outDir}`);

// ------------------------------------------------------------------------------------------- browser
const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const failures = [];
const fail = (msg) => failures.push(msg);

const PAGE = '<!doctype html><html><body><button id="b" style="width:200px;height:80px">tap</button></body></html>';

/** In-page helpers (stats, loudness, spectrum, wav encoding) */
const HELPERS = `
window.__stats = (buf) => {
  let peak = 0, sum = 0, nan = false, last = 0, clipped = 0;
  const sr = buf.sampleRate, n = buf.length;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const v = d[i];
      if (v !== v || v === Infinity || v === -Infinity) { nan = true; continue; }
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      if (a > 1) clipped++;
      if (a > 0.001 && i > last) last = i;
    }
  }
  const end = Math.max(1, last + 1);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < end; i++) { const v = d[i]; if (v === v) sum += v * v; }
  }
  const rms = Math.sqrt(sum / (end * buf.numberOfChannels));
  return { len: n / sr, audible: end / sr, peak, rms, nan, clipped, ...window.__analyze(buf, end) };
};
window.__windowRms = (buf, from, to) => {
  const sr = buf.sampleRate, a = Math.max(0, Math.floor(from * sr)), b = Math.min(buf.length, Math.floor(to * sr));
  let s = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = a; i < b; i++) { s += d[i] * d[i]; n++; } }
  return Math.sqrt(s / Math.max(1, n));
};
// BS.1770 K-weighting biquads (coefficients derived for any sample rate, as in libebur128)
window.__kCoefs = (sr) => {
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const s1 = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / sr);
  a0 = 1 + K / Q + K * K;
  const s2 = { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  return [s1, s2];
};
window.__fft = (re, im) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
};
/** loudness (momentary max / integrated LUFS), loudest-400ms RMS, crest, centroid, tail level */
window.__analyze = (buf, end) => {
  const sr = buf.sampleRate, n = buf.length, ch = buf.numberOfChannels;
  const [s1, s2] = window.__kCoefs(sr);
  const kSum = new Float64Array(n + 1), rSum = new Float64Array(n + 1);
  const kk = new Float64Array(n), rr = new Float64Array(n);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    // stage 1: high shelf (head acoustics)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const x = d[i] === d[i] ? d[i] : 0;
      const y = s1.b[0] * x + s1.b[1] * x1 + s1.b[2] * x2 - s1.a[0] * y1 - s1.a[1] * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      kk[i] = y; rr[i] += x * x;
    }
    // stage 2: RLB high-pass
    let p1 = 0, p2 = 0, z1 = 0, z2 = 0;
    for (let i = 0; i < n; i++) {
      const y = kk[i];
      const z = y - 2 * p1 + p2 - s2.a[0] * z1 - s2.a[1] * z2;
      p2 = p1; p1 = y; z2 = z1; z1 = z;
      kSum[i + 1] += z * z;
    }
  }
  for (let i = 0; i < n; i++) { kSum[i + 1] += kSum[i]; rSum[i + 1] = rSum[i] + rr[i]; }
  const W = Math.round(0.4 * sr), H = Math.round(0.1 * sr);
  const blocks = [];
  let mMax = -Infinity, rMax = 0;
  for (let a = 0; a + W <= n; a += H) {
    const z = (kSum[a + W] - kSum[a]) / W;
    blocks.push(z);
    if (z > 0) mMax = Math.max(mMax, -0.691 + 10 * Math.log10(z));
    rMax = Math.max(rMax, Math.sqrt((rSum[a + W] - rSum[a]) / W / ch));
  }
  const lk = (z) => -0.691 + 10 * Math.log10(z);
  let gated = blocks.filter((z) => z > 0 && lk(z) > -70);
  let integrated = -Infinity;
  if (gated.length) {
    const rel = lk(gated.reduce((s, z) => s + z, 0) / gated.length) - 10;
    gated = gated.filter((z) => lk(z) > rel);
    if (gated.length) integrated = lk(gated.reduce((s, z) => s + z, 0) / gated.length);
  }
  // spectral centroid over the audible part (energy-weighted average of per-frame centroids)
  const N = 2048, hann = new Float64Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const re = new Float64Array(N), im = new Float64Array(N);
  let cNum = 0, cDen = 0;
  const hop = Math.max(N, Math.floor(end / 160 / N) * N);
  for (let a = 0; a + N <= end; a += hop) {
    let e = 0;
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (let c = 0; c < ch; c++) v += buf.getChannelData(c)[a + i];
      v /= ch; re[i] = v * hann[i]; im[i] = 0; e += v * v;
    }
    if (e < 1e-9) continue;
    window.__fft(re, im);
    let num = 0, den = 0;
    for (let k = 1; k < N / 2; k++) { const m = Math.hypot(re[k], im[k]); num += m * k * sr / N; den += m; }
    if (den > 0) { cNum += (num / den) * e; cDen += e; }
  }
  const tailN = Math.round(0.3 * sr);
  const tail = Math.sqrt((rSum[n] - rSum[Math.max(0, n - tailN)]) / Math.max(1, tailN) / ch);
  return { lufsM: mMax, lufsI: integrated, rms400: rMax, centroid: cDen > 0 ? cNum / cDen : 0, tail };
};
window.__wav = (buf) => {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  const bytes = new Uint8Array(out.buffer); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
`;

async function newPage(initScript) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message ? e.message : e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  if (initScript) await page.addInitScript(initScript);
  // a real navigation (not setContent) so init scripts run before the bundle loads
  await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
  await page.addScriptTag({ content: HELPERS });
  await page.addScriptTag({ content: bundle });
  return { page, errors };
}

const db = (x) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
const dbn = (x) => (x > 0 ? 20 * Math.log10(x) : -200);
const fx = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-inf');
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);
const rows = [];
const notes = [];
function addRow(kind, name, st, extra = '', cat = '') {
  const problems = [];
  if (st.error) problems.push(`threw: ${st.error}`);
  else {
    if (st.nan) problems.push('NaN');
    if (st.peak > 1.0) problems.push(`clips (peak ${st.peak.toFixed(3)}, ${st.clipped} samples)`);
    if (!(st.rms > 1e-4)) problems.push('silent');
    // a one-shot must have died away before the end of its render window
    if (kind === 'sfx' && st.tail > 0.001) problems.push(`tail does not decay (last 0.3 s at ${db(st.tail)} dBFS)`);
  }
  const status = problems.length ? 'FAIL ' + problems.join(', ') : st.peak > 0.95 ? 'ok (hot)' : 'ok';
  if (problems.length) fail(`${kind} ${name}: ${problems.join(', ')}`);
  rows.push({ kind, name, st, status, extra, cat });
}

// ------------------------------------------------------------------------------------------- 1) offline renders
const sfxStats = {};
{
  const { page, errors } = await newPage();
  const meta = await page.evaluate(() => ({
    sfx: window.SigilfallAudio.SFX_NAMES,
    cats: window.SigilfallAudio.SFX_CATEGORY,
    tracks: window.SigilfallAudio.MUSIC_TRACKS,
    songErrors: window.SigilfallAudio.validateSongs(),
    info: window.SigilfallAudio.songInfo(),
  }));
  for (const e of meta.songErrors) fail(`song notation: ${e}`);
  for (const n of REQUIRED_SFX) if (!meta.sfx.includes(n)) fail(`missing required SfxName '${n}'`);
  for (const n of meta.sfx) if (!REQUIRED_SFX.includes(n)) notes.push(`note: SfxName '${n}' is not in the REQUIRED_SFX list of this script`);
  for (const t of REQUIRED_TRACKS) if (!meta.tracks.includes(t)) fail(`missing required MusicTrack '${t}'`);
  if (wavDir) fs.mkdirSync(wavDir, { recursive: true });

  const renderOne = async (kind, name, fnSrc, argsForFn) => {
    const st = await page.evaluate(
      async ({ fnSrc, argsForFn, wantWav }) => {
        try {
          const fn = new Function('A', 'args', `return (${fnSrc})(A, ...args);`);
          const t0 = performance.now();
          const res = await fn(window.SigilfallAudio, argsForFn);
          const ms = performance.now() - t0;
          const buf = res.buffer ?? res;
          const s = window.__stats(buf);
          s.xrt = buf.length / buf.sampleRate / (ms / 1000);
          for (const k of ['sources', 'sampleBytes', 'maxVoices', 'maxSources']) if (res[k] !== undefined) s[k] = res[k];
          if (wantWav) s.wav = window.__wav(buf);
          window.__lastBuf = buf;
          return s;
        } catch (e) {
          return { error: String(e && e.stack ? e.stack : e) };
        }
      },
      { fnSrc, argsForFn, wantWav: !!wavDir },
    );
    if (st.wav && wavDir) {
      fs.writeFileSync(path.join(wavDir, `${kind}-${name}.wav`), Buffer.from(st.wav, 'base64'));
      delete st.wav;
    }
    return st;
  };

  const t1 = Date.now();
  for (const name of meta.sfx) {
    const st = await renderOne('sfx', name, '(A, n, s) => A.renderSfxInfo(n, { seconds: s })', [name, SFX_WINDOW_S]);
    sfxStats[name] = st;
    addRow('sfx', name, st, '', meta.cats[name] ?? '?');
  }

  // --- UI vs combat balance: every UI sound >= UI_MARGIN_DB below the mean physical hit
  const ok = (n) => sfxStats[n] && !sfxStats[n].error;
  const hits = HIT_SET.filter(ok);
  const meanDb = (vals) => 10 * Math.log10(vals.reduce((s, v) => s + Math.pow(10, v / 10), 0) / Math.max(1, vals.length));
  const hitRms = meanDb(hits.map((n) => dbn(sfxStats[n].rms400)));
  const hitLufs = meanDb(hits.map((n) => sfxStats[n].lufsM));
  const ui = meta.sfx.filter((n) => meta.cats[n] === 'ui' && ok(n));
  const balance = { hitRms, hitLufs, ui: [] };
  for (const n of ui) {
    const r = dbn(sfxStats[n].rms400) - hitRms;
    const l = sfxStats[n].lufsM - hitLufs;
    balance.ui.push({ n, r, l });
    if (r > -UI_MARGIN_DB || l > -UI_MARGIN_DB) fail(`balance: UI sound '${n}' only ${fx(-r)} dB (RMS) / ${fx(-l)} LU below the hits (need >= ${UI_MARGIN_DB})`);
  }

  // --- voice limiting / spam safety
  const spamCases = [
    ['hit x40 at once', [['hit'], 40, 0]],
    ['hit x40, 40 ms apart', [['hit'], 40, 0.04]],
    ['finisher+explosion+ultimateBoom x6, 50 ms apart', [['finisher', 'explosion', 'ultimateBoom'], 6, 0.05]],
    ['every SFX at once', [meta.sfx, 1, 0]],
    ['tap x30, 30 ms apart', [['tap'], 30, 0.03]],
  ];
  const spamRows = [];
  for (const [label, a] of spamCases) {
    const st = await renderOne('spam', label.replace(/\W+/g, '-'), '(A, n, c, s) => A.renderSfxSpam(n, c, s, { seconds: 6 })', a);
    spamRows.push({ label, st });
    if (st.error) fail(`spam ${label}: threw ${st.error}`);
    else if (st.peak > 1.0 || st.nan) fail(`spam ${label}: peak ${st.peak.toFixed(3)}${st.nan ? ' NaN' : ''}`);
  }

  // --- music excerpts (from the start, incl. intro) with loudness and cost
  for (const tr of meta.tracks) {
    const st = await renderOne('music', tr, '(A, t) => A.renderMusicInfo(t, 12)', [tr]);
    const info = meta.info.find((i) => i.track === tr);
    const form = `${info.bars} bars, ${info.bpm} bpm, intro ${info.loopStart.toFixed(1)} s + loop ${info.loopSeconds.toFixed(1)} s`;
    addRow('music', tr, st, form);
  }
  if (!quick) {
    for (const tr of meta.tracks) {
      const info = meta.info.find((i) => i.track === tr);
      const total = info.seconds + 5;
      const st = await renderOne('loop', tr, '(A, t, s) => A.renderMusicInfo(t, s)', [tr, total]);
      // seam: playback jumps from the end (info.seconds) back to the end of the intro (loopStart)
      const seamT = info.seconds + 0.02;
      const seam = await page.evaluate(
        ({ seamT, loopT }) => {
          const b = window.__lastBuf;
          return {
            before: window.__windowRms(b, seamT - 1, seamT),
            after: window.__windowRms(b, seamT, seamT + 1),
            jump: window.__windowRms(b, seamT - 0.05, seamT + 0.05),
            first: window.__windowRms(b, loopT, loopT + 2),
            again: window.__windowRms(b, seamT, seamT + 2),
          };
        },
        { seamT, loopT: info.loopStart + 0.02 },
      );
      const seamDiff = dbn(seam.after) - dbn(seam.before);
      const repeatDiff = dbn(seam.again) - dbn(seam.first);
      if (!st.error) {
        if (seam.before < 1e-3 || seam.after < 1e-3) fail(`loop ${tr}: silence at the loop seam (${db(seam.before)} / ${db(seam.after)} dBFS)`);
        if (Math.abs(seamDiff) > 9) fail(`loop ${tr}: level jumps ${fx(seamDiff)} dB across the loop seam`);
        if (Math.abs(repeatDiff) > 4) fail(`loop ${tr}: 2nd pass starts ${fx(repeatDiff)} dB off the 1st pass`);
      }
      addRow('loop', tr, st, `seam ${db(seam.before)}→${db(seam.after)} dB (Δ${fx(seamDiff)}), pass2 vs pass1 Δ${fx(repeatDiff)} dB`);
    }
  }
  for (const e of errors) fail(`page error during offline renders: ${e}`);
  console.log(`offline renders done in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  await page.close();

  globalThis.__balance = balance;
  globalThis.__spamRows = spamRows;
}

// ------------------------------------------------------------------------------------------- 2) live object
const live = [];
const check = (ok, label) => {
  live.push(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) fail(`live: ${label}`);
};
{
  // count AudioContext constructions and tap the master output with an analyser
  const init = () => {
    window.__ctxCount = 0;
    const Orig = window.AudioContext;
    if (!Orig) return;
    class Counted extends Orig {
      constructor(...a) {
        super(...a);
        window.__ctxCount++;
        window.__ctx = this;
        this.__an = this.createAnalyser();
        this.__an.fftSize = 2048;
      }
    }
    window.AudioContext = Counted;
    const origConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest, ...rest) {
      const r = origConnect.call(this, dest, ...rest);
      try {
        if (dest instanceof AudioDestinationNode && this.context.__an && this !== this.context.__an) origConnect.call(this, this.context.__an);
      } catch {
        /* ignore */
      }
      return r;
    };
  };
  const { page, errors } = await newPage(init);
  const pre = await page.evaluate(() => {
    const A = window.SigilfallAudio;
    const out = { threw: null };
    try {
      for (const n of A.SFX_NAMES) A.audio.sfx(n, { volume: 0.5, pitch: 1.1, delay: 0.1 });
      A.audio.music('battle');
      A.audio.setMusicVolume(0.5);
      A.audio.setSfxVolume(0.8);
      A.audio.setSuspended(true);
      A.audio.setSuspended(false);
      A.audio.music(null);
      A.audio.music('title');
      A.audio.sfx('nonexistent');
    } catch (e) {
      out.threw = String(e);
    }
    out.ctxCount = window.__ctxCount;
    out.unlocked = A.audio.unlocked;
    return out;
  });
  check(pre.threw === null, `calls before unlock() do not throw${pre.threw ? ' (' + pre.threw + ')' : ''}`);
  check(pre.ctxCount === 0, `no AudioContext is created before unlock() (count=${pre.ctxCount})`);
  check(pre.unlocked === false, 'audio.unlocked is false before unlock()');

  await page.evaluate(() => {
    const unlock = () => window.SigilfallAudio.audio.unlock();
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('touchend', unlock);
    document.addEventListener('click', unlock);
  });
  await page.click('#b');
  await page.waitForTimeout(400);
  const post = await page.evaluate(() => ({
    ctxCount: window.__ctxCount,
    unlocked: window.SigilfallAudio.audio.unlocked,
    state: window.__ctx && window.__ctx.state,
  }));
  check(post.ctxCount === 1, `exactly one AudioContext after click-unlock (count=${post.ctxCount}, repeated unlock() calls)`);
  check(post.unlocked === true && post.state === 'running', `unlocked after a real click (state=${post.state})`);

  // the pending 'title' track should be playing now: measure live output
  const measure = (ms) =>
    page.evaluate(async (ms) => {
      const an = window.__ctx.__an;
      const d = new Float32Array(an.fftSize);
      let peak = 0;
      let sum = 0;
      let n = 0;
      const end = performance.now() + ms;
      while (performance.now() < end) {
        an.getFloatTimeDomainData(d);
        for (const v of d) {
          sum += v * v;
          n++;
          peak = Math.max(peak, Math.abs(v));
        }
        await new Promise((r) => setTimeout(r, 40));
      }
      return { rms: Math.sqrt(sum / Math.max(1, n)), peak };
    }, ms);
  const m1 = await measure(1500);
  check(m1.rms > 1e-3, `pending music('title') starts on unlock and is audible live (rms ${db(m1.rms)} dBFS)`);

  const spam = await page.evaluate(async () => {
    const A = window.SigilfallAudio;
    try {
      for (let r = 0; r < 3; r++) for (const n of A.SFX_NAMES) A.audio.sfx(n);
      for (let i = 0; i < 60; i++) A.audio.sfx('hit', { delay: i * 0.01, pitch: 0.9 + Math.random() * 0.2 });
      for (let i = 0; i < 40; i++) A.audio.sfx('tap');
      return null;
    } catch (e) {
      return String(e);
    }
  });
  check(spam === null, `rapid-fire: all ${''}SFX x3 + 60 hits + 40 taps do not throw${spam ? ' (' + spam + ')' : ''}`);
  const m2 = await measure(1200);
  check(m2.rms > 1e-3, `SFX spam is audible live (rms ${db(m2.rms)} dBFS, peak ${m2.peak.toFixed(3)})`);
  check(m2.peak <= 1.0, `SFX spam + music does not clip live (peak ${m2.peak.toFixed(3)})`);

  const xf = await page.evaluate(async () => {
    const A = window.SigilfallAudio.audio;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      for (const t of ['battle', 'battle', 'boss', 'tower', 'summon', 'adventure']) {
        A.music(t);
        await wait(350);
      }
      A.setMusicVolume(0.2);
      A.setMusicVolume(1);
      A.setSfxVolume(0);
      A.sfx('confirm');
      A.setSfxVolume(1);
      return null;
    } catch (e) {
      return String(e);
    }
  });
  check(xf === null, `fast music switching / volume changes do not throw${xf ? ' (' + xf + ')' : ''}`);
  const m3 = await measure(1200);
  check(m3.rms > 1e-3, `music audible after crossfades (rms ${db(m3.rms)} dBFS)`);

  await page.evaluate(() => window.SigilfallAudio.audio.music(null));
  await page.waitForTimeout(1700);
  const m4 = await measure(600);
  check(m4.rms < 1e-3, `music(null) fades to silence (rms ${db(m4.rms)} dBFS)`);

  const susp = await page.evaluate(async () => {
    const A = window.SigilfallAudio.audio;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    A.music('adventure');
    A.setSuspended(true);
    await wait(200);
    const s1 = window.__ctx.state;
    A.sfx('hit');
    A.setSuspended(false);
    await wait(200);
    const s2 = window.__ctx.state;
    let vis = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => vis === 'hidden' });
    vis = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(200);
    const s3 = window.__ctx.state;
    vis = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(250);
    const s4 = window.__ctx.state;
    return { s1, s2, s3, s4 };
  });
  check(susp.s1 === 'suspended' && susp.s2 === 'running', `setSuspended(true/false) suspends and resumes (${susp.s1} -> ${susp.s2})`);
  check(susp.s3 === 'suspended' && susp.s4 === 'running', `visibilitychange hidden/visible suspends and resumes (${susp.s3} -> ${susp.s4})`);
  const m5 = await measure(1200);
  check(m5.rms > 1e-3, `music resumes after suspend/visibility (rms ${db(m5.rms)} dBFS)`);

  for (const e of errors) fail(`page error (live): ${e}`);
  check(errors.length === 0, `no page errors / console errors in live test${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();
}
{
  // no Web Audio at all
  const { page, errors } = await newPage(() => {
    delete window.AudioContext;
    delete window.webkitAudioContext;
    window.AudioContext = undefined;
  });
  const r = await page.evaluate(() => {
    const A = window.SigilfallAudio.audio;
    try {
      A.unlock();
      A.unlock();
      A.sfx('hit');
      A.music('battle');
      A.setMusicVolume(0.3);
      A.setSfxVolume(0.3);
      A.setSuspended(true);
      A.setSuspended(false);
      A.music(null);
      return { threw: null, unlocked: A.unlocked };
    } catch (e) {
      return { threw: String(e), unlocked: null };
    }
  });
  check(r.threw === null && r.unlocked === false, `without Web Audio every call is a silent no-op${r.threw ? ' (' + r.threw + ')' : ''}`);
  for (const e of errors) fail(`page error (no web audio): ${e}`);
  await page.close();
}
await browser.close();

// ------------------------------------------------------------------------------------------- report
console.log('');
console.log(
  `${pad('kind', 6)} ${pad('name', 13)} ${pad('cat', 7)} ${padL('audible', 7)} ${padL('pk dB', 6)} ${padL('rms dB', 7)} ${padL('crest', 5)} ${padL('LUFS-M', 7)} ${padL('LUFS-I', 7)} ${padL('cent Hz', 7)} ${padL('nodes', 6)} ${padL('xRT', 4)}  status`,
);
console.log('-'.repeat(118));
console.log('(rms over the audible part; crest = peak/rms dB; LUFS-M = loudest 400 ms (BS.1770); nodes = source nodes created;');
console.log(' cent = spectral centroid; xRT = offline render speed in multiples of realtime, a CPU-cost indicator)');
for (const r of rows) {
  const s = r.st;
  if (s.error) {
    console.log(`${pad(r.kind, 6)} ${pad(r.name, 13)} ${r.status}`);
    continue;
  }
  console.log(
    `${pad(r.kind, 6)} ${pad(r.name, 13)} ${pad(r.cat, 7)} ${padL(s.audible.toFixed(2), 7)} ${padL(db(s.peak), 6)} ${padL(db(s.rms), 7)} ${padL(fx(dbn(s.peak) - dbn(s.rms)), 5)} ${padL(fx(s.lufsM), 7)} ${padL(fx(s.lufsI), 7)} ${padL(s.centroid.toFixed(0), 7)} ${padL(s.sources ?? '?', 6)} ${padL(s.xrt ? s.xrt.toFixed(0) : '?', 4)}  ${r.status}${r.extra ? '  ' + r.extra : ''}${s.sampleBytes ? `  samples ${(s.sampleBytes / 1048576).toFixed(1)} MiB` : ''}`,
  );
}
const bal = globalThis.__balance;
if (bal) {
  console.log('');
  console.log(`UI vs combat balance (reference = mean of ${HIT_SET.join('/')}: loudest-400ms RMS ${fx(bal.hitRms)} dBFS, ${fx(bal.hitLufs)} LUFS-M)`);
  const worst = bal.ui.reduce((w, u) => (Math.max(u.r, u.l) > Math.max(w.r, w.l) ? u : w), bal.ui[0]);
  console.log(
    '  ' + bal.ui.map((u) => `${u.n} ${fx(u.r)}/${fx(u.l)}`).join(', '),
  );
  if (worst) console.log(`  loudest UI sound: ${worst.n} at ${fx(-worst.r)} dB (RMS) / ${fx(-worst.l)} LU below the hits (need >= ${UI_MARGIN_DB})`);
}
const spam = globalThis.__spamRows;
if (spam) {
  console.log('');
  console.log('Voice limiting / spam:');
  for (const { label, st } of spam) {
    if (st.error) console.log(`  ${label}: FAIL ${st.error}`);
    else console.log(`  ${pad(label, 50)} peak ${db(st.peak)} dBFS, LUFS-M ${fx(st.lufsM)}, max voices ${st.maxVoices}, max sources ${st.maxSources}`);
  }
}
console.log('');
for (const l of live) console.log(l);
console.log('');
for (const n of notes) console.log(n);
if (wavDir) console.log(`WAV files written to ${wavDir}`);
if (failures.length) {
  console.log(`AUDIO CHECK FAILED (${failures.length}):`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log(
  `AUDIO CHECK PASSED: ${rows.filter((r) => r.kind === 'sfx').length} sfx, ${rows.filter((r) => r.kind === 'music').length} music excerpts${quick ? '' : ', ' + rows.filter((r) => r.kind === 'loop').length + ' full loops'}, ${spam ? spam.length : 0} spam tests, ${live.length} live checks`,
);
