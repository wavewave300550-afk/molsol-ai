#!/usr/bin/env node
/**
 * Post-build step: folds dist/ into ONE self-contained dist/index.html (scripts, styles and
 * fonts inlined as data URIs) so the game runs from a single file — e.g. as a hosted
 * artifact, from file://, or dropped onto any static host.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const htmlPath = join(dist, 'index.html');
if (!existsSync(htmlPath)) { console.error('dist/index.html not found; run vite build first.'); process.exit(1); }

const MIME = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const local = (ref) => resolve(dist, ref.replace(/^\.?\//, '').split(/[?#]/)[0]);
const dataUri = (file) => `data:${MIME[extname(file)] ?? 'application/octet-stream'};base64,${readFileSync(file).toString('base64')}`;

/** Inline url(...) references inside CSS, resolved relative to the CSS file. */
function inlineCssUrls(css, cssFile) {
  return css.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, ref) => {
    if (/^(data:|https?:|#)/.test(ref)) return m;
    const f = resolve(dirname(cssFile), ref.split(/[?#]/)[0]);
    return existsSync(f) ? `url(${dataUri(f)})` : m;
  });
}

let html = readFileSync(htmlPath, 'utf8');
let scripts = 0, styles = 0;

html = html.replace(/<link\s+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (m, href) => {
  const f = local(href);
  if (!existsSync(f)) return m;
  styles++;
  return `<style>${inlineCssUrls(readFileSync(f, 'utf8'), f)}</style>`;
});

html = html.replace(/<script\s+type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (m, src) => {
  const f = local(src);
  if (!existsSync(f)) return m;
  scripts++;
  // keep a literal "</script" inside the bundle from closing the tag early
  const js = readFileSync(f, 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});

// drop now-unneeded preload hints
html = html.replace(/<link\s+rel="modulepreload"[^>]*>\s*/g, '');

writeFileSync(htmlPath, html);
const kb = (statSync(htmlPath).size / 1024).toFixed(0);
const left = readdirSync(join(dist, 'assets'), { withFileTypes: true }).length;
console.log(`inline-build: ${scripts} script(s), ${styles} stylesheet(s) inlined → dist/index.html (${kb} KB; ${left} asset file(s) left for reference)`);
