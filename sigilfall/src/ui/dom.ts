/** Tiny DOM helpers. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K';
  return n.toLocaleString('en-US');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Pointer "tap" that tolerates small finger movement. */
export function onTap(target: HTMLElement, fn: (e: PointerEvent) => void): () => void {
  let sx = 0, sy = 0, down = false;
  const d = (e: PointerEvent) => { down = true; sx = e.clientX; sy = e.clientY; };
  const u = (e: PointerEvent) => {
    if (!down) return;
    down = false;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) < 14) fn(e);
  };
  target.addEventListener('pointerdown', d);
  target.addEventListener('pointerup', u);
  return () => {
    target.removeEventListener('pointerdown', d);
    target.removeEventListener('pointerup', u);
  };
}

/** Wrap digit runs in `.num` so serif display text keeps readable numerals (Cinzel's "1" reads as "I"). */
export function numerals(html: string): string {
  return html.replace(/(<[^>]*>)|(\d[\d,./:]*\d|\d)/g, (m, tag) => (tag ? m : `<span class="num">${m}</span>`));
}
