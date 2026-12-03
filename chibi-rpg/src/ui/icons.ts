import type { RaceId } from '../core/types';

/**
 * Embossed pastel icons as inline SVG. Gradients are defined once in a hidden
 * global <svg> (see `installIconDefs`) and referenced by id.
 */

const INK = '#6b4f7a';

const GRADS: Record<string, [string, string]> = {
  pink: ['#ffe1ee', '#ff8fbd'],
  blue: ['#e3f3ff', '#7fbef3'],
  mint: ['#e2fbf1', '#6fd2ae'],
  purple: ['#efe6ff', '#a98bf0'],
  gold: ['#fff6d2', '#f2b94a'],
  cream: ['#fffdf6', '#f3dcb8'],
  peach: ['#ffeede', '#ffb07a'],
  red: ['#ffe0e0', '#ff7a8a'],
  skin: ['#fff4ea', '#ffd2b8'],
  silver: ['#ffffff', '#c9c3dc'],
  teal: ['#e0fbfc', '#5cc9d3'],
  night: ['#e6d6ff', '#7a52c4'],
};

export function installIconDefs(): void {
  if (document.getElementById('icon-defs')) return;
  const stops = Object.entries(GRADS)
    .map(
      ([k, [a, b]]) =>
        `<linearGradient id="g-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`,
    )
    .join('');
  const svg = `<svg id="icon-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${stops}
    <radialGradient id="g-shine" cx="0.35" cy="0.3" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs></svg>`;
  document.body.insertAdjacentHTML('afterbegin', svg);
}

function svg(body: string, cls = ''): string {
  return `<svg class="ico ${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;
}

const S = `stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const shine = (cx: number, cy: number, rx: number, ry: number) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" opacity="0.75"/>`;

export const icons = {
  summon: () =>
    svg(`
      <path d="M14 40h20l-3-6H17z" fill="url(#g-gold)" ${S}/>
      <circle cx="24" cy="21" r="13" fill="url(#g-purple)" ${S}/>
      <circle cx="24" cy="21" r="13" fill="url(#g-shine)"/>
      <path d="M24 12l2.2 6.2L32 21l-5.8 2.6L24 30l-2.2-6.4L16 21l5.8-2.8z" fill="#fff" opacity="0.95"/>
      ${shine(18, 15, 3.5, 2.2)}
      <path d="M38 8l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" fill="#ffe7a3" ${S} stroke-width="1.4"/>`),
  characters: () =>
    svg(`
      <path d="M10 42c1-8 6.5-12 14-12s13 4 14 12z" fill="url(#g-blue)" ${S}/>
      <circle cx="24" cy="20" r="12.5" fill="url(#g-skin)" ${S}/>
      <path d="M11.6 20c0-8 5.4-12.6 12.4-12.6S36.4 12 36.4 20c-3-1-5-3.4-6-6-2.6 3-8 4.6-13 4-1.6 1-3.6 1.6-5.8 2z" fill="url(#g-pink)" ${S}/>
      <circle cx="19.5" cy="23" r="2" fill="${INK}"/><circle cx="28.5" cy="23" r="2" fill="${INK}"/>
      <ellipse cx="16.5" cy="27" rx="2.2" ry="1.3" fill="#ff9ec4" opacity="0.8"/><ellipse cx="31.5" cy="27" rx="2.2" ry="1.3" fill="#ff9ec4" opacity="0.8"/>
      <path d="M33 9l5-3 1 5.5-5 .5z M33 9l-1.4 5 4.4-1.6z" fill="url(#g-gold)" ${S} stroke-width="1.6"/>
      ${shine(18, 13, 3, 1.6)}`),
  adventure: () =>
    svg(`
      <path d="M33.5 6.5l8 8-17 17-8-8z" fill="url(#g-blue)" ${S}/>
      <path d="M33.5 6.5l8 8-3 3-8-8z" fill="#fff" opacity="0.55"/>
      <path d="M13 24.5l10.5 10.5-3.5 3.5-10.5-10.5z" fill="url(#g-gold)" ${S}/>
      <path d="M14 34l-6 6" ${S} stroke-width="5" />
      <path d="M14 34l-6 6" stroke="url(#g-peach)" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="18.2" cy="29.8" r="2.6" fill="url(#g-pink)" ${S} stroke-width="1.6"/>
      <path d="M9 9l1.3 3.2L13.5 13.5 10.3 14.8 9 18 7.7 14.8 4.5 13.5 7.7 12.2z" fill="#fff4c2" ${S} stroke-width="1.4"/>`),
  tower: () =>
    svg(`
      <path d="M14 42V20h20v22z" fill="url(#g-cream)" ${S}/>
      <path d="M11 20L24 5l13 15z" fill="url(#g-purple)" ${S}/>
      <path d="M24 5V1.5l6 2-6 2" fill="url(#g-pink)" ${S} stroke-width="1.6"/>
      <path d="M20 42v-7a4 4 0 0 1 8 0v7z" fill="url(#g-peach)" ${S}/>
      <rect x="21" y="23" width="6" height="7" rx="3" fill="url(#g-blue)" ${S} stroke-width="1.8"/>
      <path d="M12 20h24" ${S}/>
      ${shine(19, 14, 3, 1.8)}`),
  inventory: () =>
    svg(`
      <path d="M17 14a7 7 0 0 1 14 0" fill="none" ${S} stroke-width="3"/>
      <rect x="8" y="14" width="32" height="27" rx="9" fill="url(#g-mint)" ${S}/>
      <rect x="13" y="24" width="22" height="12" rx="5" fill="url(#g-cream)" ${S}/>
      <rect x="20.5" y="20" width="7" height="8" rx="2.5" fill="url(#g-gold)" ${S} stroke-width="1.8"/>
      ${shine(15, 19, 4, 2)}`),
  settings: () =>
    svg(`
      <path d="M24 5l3.4 4.6 5.6-1.4.8 5.7 5.2 2.6-2.4 5.2 2.4 5.2-5.2 2.6-.8 5.7-5.6-1.4L24 43l-3.4-4.6-5.6 1.4-.8-5.7L9 31.5l2.4-5.2L9 21.1l5.2-2.6.8-5.7 5.6 1.4z" fill="url(#g-purple)" ${S}/>
      <circle cx="24" cy="24" r="7" fill="url(#g-cream)" ${S}/>
      <path d="M24 27.6l-3.2-3a2 2 0 0 1 3.2-2.3 2 2 0 0 1 3.2 2.3z" fill="#ff9ec4"/>
      ${shine(18, 14, 3, 1.6)}`),
  pause: () =>
    svg(`<rect x="13" y="11" width="8" height="26" rx="4" fill="url(#g-blue)" ${S}/><rect x="27" y="11" width="8" height="26" rx="4" fill="url(#g-blue)" ${S}/>`),
  auto: () =>
    svg(`
      <path d="M37 20A14 14 0 0 0 12 15" fill="none" ${S} stroke-width="5"/>
      <path d="M37 20A14 14 0 0 0 12 15" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M11 28a14 14 0 0 0 25 5" fill="none" ${S} stroke-width="5"/>
      <path d="M11 28a14 14 0 0 0 25 5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M7 10l1.5 8.5 8-3z" fill="url(#g-gold)" ${S} stroke-width="1.8"/>
      <path d="M41 38l-1.5-8.5-8 3z" fill="url(#g-gold)" ${S} stroke-width="1.8"/>`),
  lock: () =>
    svg(`<path d="M16 21v-5a8 8 0 0 1 16 0v5" fill="none" ${S} stroke-width="3.4"/><rect x="11" y="20" width="26" height="21" rx="7" fill="url(#g-silver)" ${S}/><circle cx="24" cy="29" r="3" fill="${INK}"/><path d="M24 30v5" ${S} stroke-width="3"/>`),
  check: () =>
    svg(`<circle cx="24" cy="24" r="18" fill="url(#g-mint)" ${S}/><path d="M15 24.5l6 6 12-13" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`),
  crown: () =>
    svg(`<path d="M8 36l-2-20 10 8 8-14 8 14 10-8-2 20z" fill="url(#g-gold)" ${S}/><circle cx="24" cy="27" r="3.2" fill="url(#g-pink)" ${S} stroke-width="1.6"/>${shine(15, 28, 3, 1.5)}`),
  close: () => svg(`<path d="M14 14l20 20M34 14L14 34" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><path d="M14 14l20 20M34 14L14 34" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`),
  back: () => svg(`<path d="M28 10L14 24l14 14" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M28 10L14 24l14 14" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`),
  star: () => svg(`<path d="M24 5l5.6 11.6 12.6 1.8-9.2 8.8 2.2 12.6L24 33.8l-11.2 6 2.2-12.6-9.2-8.8 12.6-1.8z" fill="url(#g-gold)" ${S}/>${shine(19, 16, 3, 1.8)}`),
  sound: () => svg(`<path d="M8 19h8l10-8v26l-10-8H8z" fill="url(#g-blue)" ${S}/><path d="M31 17a9 9 0 0 1 0 14M35 12a15 15 0 0 1 0 24" fill="none" ${S} stroke-width="3"/>`),
  sparkle: () => svg(`<path d="M24 4l4 14 14 6-14 6-4 14-4-14-14-6 14-6z" fill="url(#g-gold)" ${S} stroke-width="2"/>`),
  chart: () =>
    svg(`<circle cx="24" cy="24" r="17" fill="url(#g-cream)" ${S}/><circle cx="24" cy="12" r="4" fill="url(#g-peach)" ${S} stroke-width="1.6"/><circle cx="35" cy="28" r="4" fill="url(#g-mint)" ${S} stroke-width="1.6"/><circle cx="13" cy="28" r="4" fill="url(#g-purple)" ${S} stroke-width="1.6"/><path d="M27 15l5 8M31 31H17M16 24l5-8" fill="none" ${S} stroke-width="2"/>`),
  hp: () => svg(`<path d="M24 41S7 30.5 7 18.5A8.5 8.5 0 0 1 24 13a8.5 8.5 0 0 1 17 5.5C41 30.5 24 41 24 41z" fill="url(#g-pink)" ${S}/>${shine(16, 17, 3, 2)}`),
  atk: () => svg(`<path d="M34 8l6 6-18 18-6-6z" fill="url(#g-red)" ${S}/><path d="M12 26l10 10-3 3-10-10z" fill="url(#g-gold)" ${S}/><path d="M12 36l-4 4" ${S} stroke-width="4"/>`),
  def: () => svg(`<path d="M24 5l15 5v12c0 10-7 16-15 20C16 38 9 32 9 22V10z" fill="url(#g-blue)" ${S}/>${shine(18, 14, 3.5, 2)}<path d="M24 12v24" stroke="#fff" stroke-width="2.4" opacity="0.7"/>`),
  spd: () => svg(`<path d="M27 4L10 27h12l-3 17 19-24H26z" fill="url(#g-gold)" ${S}/>${shine(23, 14, 2.4, 1.6)}`),
} satisfies Record<string, () => string>;

export type IconName = keyof typeof icons;

export function icon(name: IconName): string {
  return icons[name]();
}

const RACE_ICONS: Record<RaceId, string> = {
  human: `<path d="M24 5l15 5v12c0 10-7 16-15 20C16 38 9 32 9 22V10z" fill="url(#g-peach)" ${S}/><path d="M24 13v18M18 19h12" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>${shine(17, 13, 3, 1.8)}`,
  dragon: `<path d="M8 30c2-12 9-20 16-22 7 2 14 10 16 22-5-3-9-3-11 0l-5 10-5-10c-2-3-6-3-11 0z" fill="url(#g-red)" ${S}/><ellipse cx="24" cy="22" rx="4" ry="6" fill="url(#g-gold)" ${S} stroke-width="1.8"/><path d="M24 18v8" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
  beast: `<ellipse cx="24" cy="31" rx="10" ry="8.5" fill="url(#g-mint)" ${S}/><circle cx="12" cy="20" r="4.6" fill="url(#g-mint)" ${S}/><circle cx="19.5" cy="12" r="4.6" fill="url(#g-mint)" ${S}/><circle cx="28.5" cy="12" r="4.6" fill="url(#g-mint)" ${S}/><circle cx="36" cy="20" r="4.6" fill="url(#g-mint)" ${S}/>${shine(20, 28, 3, 1.8)}`,
  ghost: `<path d="M11 40V21a13 13 0 0 1 26 0v19l-4.3-3.5-4.4 3.5-4.3-3.5-4.4 3.5-4.3-3.5z" fill="url(#g-blue)" ${S}/><circle cx="19.5" cy="22" r="2.4" fill="${INK}"/><circle cx="28.5" cy="22" r="2.4" fill="${INK}"/><ellipse cx="24" cy="28.5" rx="2.4" ry="1.8" fill="${INK}"/>${shine(17, 14, 3.4, 2)}`,
  light: `<g ${S} stroke-width="2.2">${Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const x1 = 24 + Math.cos(a) * 13;
    const y1 = 24 + Math.sin(a) * 13;
    const x2 = 24 + Math.cos(a) * 19;
    const y2 = 24 + Math.sin(a) * 19;
    return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke-width="4"/>`;
  }).join('')}</g><circle cx="24" cy="24" r="10.5" fill="url(#g-gold)" ${S}/>${shine(20, 20, 3.4, 2.2)}`,
  dark: `<path d="M30 6A18 18 0 1 0 42 32 14 14 0 0 1 30 6z" fill="url(#g-night)" ${S}/><path d="M33 16l1.3 3.4 3.4 1.3-3.4 1.3L33 25.4l-1.3-3.4-3.4-1.3 3.4-1.3z" fill="#ffe7a3" ${S} stroke-width="1.4"/>${shine(14, 20, 2.6, 4)}`,
  dimension: `<path d="M24 4l16 20-16 20L8 24z" fill="url(#g-teal)" ${S}/><path d="M24 4l16 20H8z" fill="url(#g-purple)" opacity="0.55"/><ellipse cx="24" cy="24" rx="19" ry="6.5" fill="none" ${S} stroke-width="2.4"/><ellipse cx="24" cy="24" rx="19" ry="6.5" fill="none" stroke="#fff" stroke-width="1" opacity="0.8"/>${shine(20, 14, 2.6, 1.6)}`,
};

export function raceIcon(race: RaceId): string {
  return svg(RACE_ICONS[race], 'race');
}
