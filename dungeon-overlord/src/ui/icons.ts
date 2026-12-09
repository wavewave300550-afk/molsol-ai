// Inline SVG icons (24x24 grid). Stroke icons use currentColor; resource icons are coloured.
const NS = 'http://www.w3.org/2000/svg';

type Shape = { d?: string; c?: [number, number, number]; fill?: string; stroke?: string; sw?: number; op?: number };

const S = (d: string): Shape => ({ d });
const F = (d: string, fill = 'currentColor'): Shape => ({ d, fill, stroke: 'none' });
const C = (x: number, y: number, r: number, fill = 'none'): Shape => ({ c: [x, y, r], fill, stroke: fill === 'none' ? undefined : 'none' });

const ICONS: Record<string, Shape[]> = {
  // resources
  gold: [
    { c: [12, 12, 9], fill: '#f5c84c', stroke: '#8a5a12', sw: 1.5 },
    { c: [12, 12, 5.6], fill: 'none', stroke: '#b07a1c', sw: 1.4 },
    { d: 'M10 9.5h3.2a1.6 1.6 0 0 1 0 3.2H10v-3.2zm0 3.2h3.6a1.6 1.6 0 0 1 0 3.2H10z', fill: 'none', stroke: '#8a5a12', sw: 1.3 },
  ],
  mana: [
    { d: 'M12 2.5c3.6 5 6.5 8.4 6.5 12a6.5 6.5 0 0 1-13 0c0-3.6 2.9-7 6.5-12z', fill: '#4fb4ff', stroke: '#164a8a', sw: 1.4 },
    { d: 'M9.2 14.5a3 3 0 0 0 2.8 3', fill: 'none', stroke: '#d6f0ff', sw: 1.5 },
  ],
  crystal: [
    { d: 'M12 2l6 6.5-6 13.5-6-13.5z', fill: '#c77dff', stroke: '#4a1a7a', sw: 1.3 },
    { d: 'M6 8.5h12M12 2v20M9 8.5 12 22M15 8.5 12 22', fill: 'none', stroke: '#f0d8ff', sw: 0.9, op: 0.8 },
  ],
  soul: [
    { d: 'M12 22c-4 0-6.5-2.8-6.5-6.3 0-3.2 2.4-5.3 3.6-8.2.7 1.8 1.5 2.6 2.4 3 0-3.3 1.4-6.2 4-8.5-.6 3.4 1.7 5.4 2.6 8.1.4 1.2.4 2.5.4 3.4C18.5 19.2 16 22 12 22z', fill: '#7af0e0', stroke: '#126a62', sw: 1.3 },
    { c: [10.2, 16.2, 1.1], fill: '#0a3a36' }, { c: [13.8, 16.2, 1.1], fill: '#0a3a36' },
  ],
  // tools
  dig: [S('M4.5 9.5C8 5.5 16 5.5 19.5 9.5'), S('M12 6.6V21')],
  fill: [S('M4 20h16l-3-6H7z'), S('M12 3v8'), S('M8.5 7.5 12 11l3.5-3.5')],
  build: [S('M3 11l9-7 9 7'), S('M5 10v10h14V10'), S('M10 20v-6h4v6')],
  door: [S('M6 21V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16'), S('M3 21h18'), C(14.5, 13, 1.2, 'currentColor'), S('M9 7v11M12 7v11')],
  trap: [S('M3 20h18'), S('M4.5 20l2.5-9 2.5 9'), S('M9.5 20l2.5-13 2.5 13'), S('M14.5 20l2.5-9 2.5 9')],
  monster: [S('M12 3C7.6 3 4.5 6.2 4.5 10.3c0 2.5 1.1 4.4 2.8 5.5V20h9.4v-4.2c1.7-1.1 2.8-3 2.8-5.5C19.5 6.2 16.4 3 12 3z'), C(9.2, 11, 1.6, 'currentColor'), C(14.8, 11, 1.6, 'currentColor'), S('M10.5 20v-2.5M13.5 20v-2.5'), S('M5.5 6 3 2.8M18.5 6 21 2.8')],
  summon: [C(12, 12, 9.5), S('M12 3.2 17.2 19.1 3.6 9.3h16.8L6.8 19.1z')],
  research: [S('M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z'), S('M4 20.5V5.5'), S('M20 18v3H6.5'), S('M8 7.5h8M8 11h6')],
  core: [S('M12 2 19 9.5 12 22 5 9.5z'), S('M5 9.5h14'), S('M9 9.5 12 2l3 7.5'), S('M9 9.5 12 22l3-12.5')],
  resources: [S('M3 21h18'), S('M6 21V12'), S('M11 21V6'), S('M16 21v-6'), S('M20 21V9')],
  play: [F('M7 4.2 20 12 7 19.8z')],
  pause: [F('M6 4h4.2v16H6zM13.8 4H18v16h-4.2z')],
  settings: [C(12, 12, 3.2), S('M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1'), C(12, 12, 6.6)],
  menu: [S('M4 6.5h16M4 12h16M4 17.5h16')],
  rotl: [S('M4 12a8 8 0 1 0 2.6-5.9'), S('M3.5 3.5V8H8')],
  rotr: [S('M20 12a8 8 0 1 1-2.6-5.9'), S('M20.5 3.5V8H16')],
  zoomin: [C(10.5, 10.5, 6.5), S('M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6')],
  zoomout: [C(10.5, 10.5, 6.5), S('M15.5 15.5 21 21M7.5 10.5h6')],
  center: [C(12, 12, 7.5), C(12, 12, 1.8, 'currentColor'), S('M12 1.8v4.4M12 17.8v4.4M1.8 12h4.4M17.8 12h4.4')],
  close: [S('M6 6l12 12M18 6 6 18')],
  back: [S('M15 5l-7 7 7 7')],
  check: [S('M5 12.5l4.5 4.5L19 7')],
  rotate: [S('M19.5 11A7.5 7.5 0 1 0 17.3 16.4'), S('M20 4.5V11h-6.5')],
  brush: [S('M3.5 20.5c3 0 5-1.4 5-3.9a2.6 2.6 0 0 0-2.6-2.6c-1.5 0-2.4 1.2-2.4 2.6z'), S('M8.2 13.8 19 3l2 2L10.2 15.8')],
  star: [F('M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z')],
  sword: [S('M20.5 3.5 9.8 14.2'), S('M20.5 3.5h-4.6M20.5 3.5v4.6'), S('M6.8 11.2l6 6'), S('M4 20l4.4-4.4')],
  swords: [S('M4 4l11.5 11.5M20 4 8.5 15.5'), S('M13 18l5-5M6 13l5 5'), S('M16.5 16.5 20 20M7.5 16.5 4 20')],
  shield: [S('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z')],
  crown: [S('M3.5 18.5h17'), S('M3.5 18.5 2.5 7.5l5.5 4.5L12 5l4 7 5.5-4.5-1 11')],
  gear: [C(12, 12, 3), S('M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M5.6 18.4l1.9-1.9M16.5 7.5l1.9-1.9'), C(12, 12, 6.4)],
  coin: [C(12, 12, 8.5), C(12, 12, 4.8)],
  pentagram: [C(12, 12, 9.5), S('M12 3.2 17.2 19.1 3.6 9.3h16.8L6.8 19.1z')],
  dna: [S('M7 3c0 6 10 5 10 9s-10 3-10 9'), S('M17 3c0 6-10 5-10 9s10 3 10 9'), S('M8.5 6.5h7M8.5 17.5h7M9.8 12h4.4')],
  book: [S('M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z'), S('M4 20.5V5.5'), S('M20 18v3H6.5')],
  upgrade: [S('M12 20V5'), S('M5.5 11.5 12 5l6.5 6.5'), S('M5 20h14')],
  trash: [S('M4 7h16M9.5 7V4h5v3M6 7l1 13h10l1-13')],
  info: [C(12, 12, 9), S('M12 11v6'), C(12, 7.6, 1.1, 'currentColor')],
  heart: [F('M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z')],
  hourglass: [S('M6 3h12M6 21h12'), S('M7 3c0 5 10 6 10 9s-10 4-10 9'), S('M17 3c0 5-10 6-10 9s10 4 10 9')],
  flag: [S('M5 21V4'), S('M5 4h12l-2.5 4.5L17 13H5')],
  skull: [S('M12 3C7.6 3 4.5 6 4.5 10c0 2.4 1.1 4.2 2.8 5.3V19h9.4v-3.7c1.7-1.1 2.8-2.9 2.8-5.3C19.5 6 16.4 3 12 3z'), C(9.2, 10.5, 1.7, 'currentColor'), C(14.8, 10.5, 1.7, 'currentColor')],
  save: [S('M5 3h11l3 3v15H5z'), S('M8 3v5h7V3'), S('M8 21v-7h8v7')],
  load: [S('M4 7h6l2 2h8v11H4z'), S('M12 17v-6M9 14l3 3 3-3')],
  copy: [S('M8 8h12v12H8z'), S('M4 16V4h12')],
  eye: [S('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z'), C(12, 12, 3)],
  lock: [S('M6 11h12v10H6z'), S('M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11')],
  plus: [S('M12 5v14M5 12h14')],
  minus: [S('M5 12h14')],
  bolt: [F('M13 2 4.5 13.5H11L10 22l8.5-11.5H12z')],
  path: [S('M5 20c0-6 14-4 14-10 0-3-3-5-7-5'), S('M9 2l3 3-3 3')],
};

export function icon(name: string, size = 22, cls = ''): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'ico ' + cls);
  svg.setAttribute('aria-hidden', 'true');
  const shapes = ICONS[name] ?? ICONS.info;
  for (const sh of shapes) {
    const el = sh.c ? document.createElementNS(NS, 'circle') : document.createElementNS(NS, 'path');
    if (sh.c) { el.setAttribute('cx', String(sh.c[0])); el.setAttribute('cy', String(sh.c[1])); el.setAttribute('r', String(sh.c[2])); }
    else el.setAttribute('d', sh.d!);
    el.setAttribute('fill', sh.fill ?? 'none');
    if (sh.stroke !== 'none') {
      el.setAttribute('stroke', sh.stroke ?? 'currentColor');
      el.setAttribute('stroke-width', String(sh.sw ?? 2));
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('stroke-linejoin', 'round');
    }
    if (sh.op !== undefined) el.setAttribute('opacity', String(sh.op));
    svg.appendChild(el);
  }
  return svg;
}
