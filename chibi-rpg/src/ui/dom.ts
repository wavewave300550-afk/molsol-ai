import type { AudioSystem, Sfx } from '../core/audio';

type Child = Node | string | null | undefined | false;

/** Tiny element builder. `html:` sets innerHTML (trusted, internal strings only). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; html?: string; text?: string; attrs?: Record<string, string>; style?: Partial<CSSStyleDeclaration> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.html !== undefined) el.innerHTML = props.html;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  if (props.style) Object.assign(el.style, props.style);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

let audioRef: AudioSystem | null = null;
export function setUiAudio(a: AudioSystem): void {
  audioRef = a;
}
export function sfx(name: Sfx): void {
  audioRef?.play(name);
}

/**
 * Makes an element feel like a game button: squash on press, spring on
 * release, sound on activation. Returns the element for chaining.
 */
export function pressable<T extends HTMLElement>(el: T, onTap: (e: Event) => void, sound: Sfx | null = 'tap'): T {
  el.classList.add('pressable');
  const down = () => {
    el.classList.remove('released');
    el.classList.add('pressed');
  };
  const up = () => {
    if (!el.classList.contains('pressed')) return;
    el.classList.remove('pressed');
    el.classList.remove('released');
    void el.offsetWidth; // restart the spring animation
    el.classList.add('released');
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('animationend', () => el.classList.remove('released'));
  el.addEventListener('click', (e) => {
    if (el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true') {
      sfx('locked');
      return;
    }
    if (sound) sfx(sound);
    onTap(e);
  });
  return el;
}

/** Floating toast message. */
export function toast(host: HTMLElement, message: string, ms = 1600): void {
  const t = h('div', { class: 'toast', text: message });
  host.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
