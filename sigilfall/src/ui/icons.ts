/** Inline SVG icons (no external assets). */
const svg = (body: string, vb = '0 0 32 32') => `<svg class="svgi" viewBox="${vb}" aria-hidden="true">${body}</svg>`;

export const ICON = {
  starstone: svg(`<defs><linearGradient id="gs" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6ff"/><stop offset=".45" stop-color="#ff8af0"/><stop offset="1" stop-color="#6a3cff"/></linearGradient></defs>
    <path d="M16 2 26 11 16 30 6 11Z" fill="url(#gs)" stroke="#2a1050" stroke-width="1.5"/><path d="M6 11h20M16 2l-4 9 4 19 4-19z" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1"/>`),
  gold: svg(`<defs><radialGradient id="gg" cx=".35" cy=".3"><stop offset="0" stop-color="#fff3b0"/><stop offset=".6" stop-color="#f2b53a"/><stop offset="1" stop-color="#9a5a12"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13" fill="url(#gg)" stroke="#5a320a" stroke-width="1.5"/><circle cx="16" cy="16" r="9" fill="none" stroke="#fff2b8" stroke-opacity=".7"/><path d="M16 9l2 5h5l-4 3 1.6 5L16 19l-4.6 3L13 17l-4-3h5z" fill="#fff2b8" fill-opacity=".85"/>`),
  scroll: svg(`<rect x="7" y="6" width="18" height="20" rx="2" fill="#f4e2b8" stroke="#6a4a1a" stroke-width="1.5"/><rect x="4" y="4" width="24" height="5" rx="2.5" fill="#c89a4a" stroke="#6a4a1a" stroke-width="1.5"/><rect x="4" y="23" width="24" height="5" rx="2.5" fill="#c89a4a" stroke="#6a4a1a" stroke-width="1.5"/><circle cx="16" cy="16" r="4" fill="none" stroke="#c0303a" stroke-width="1.6"/><path d="M16 12v8M12 16h8" stroke="#c0303a" stroke-width="1.2"/>`),
  prism: svg(`<defs><linearGradient id="gp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ff3ff"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#ff58d2"/></linearGradient></defs><path d="M16 3 27 16 16 29 5 16Z" fill="url(#gp)" stroke="#2a1050" stroke-width="1.5"/><path d="M16 3v26M5 16h22" stroke="#fff" stroke-opacity=".6"/>`),
  tome_s: svg(`<path d="M6 6h16a3 3 0 0 1 3 3v17H9a3 3 0 0 1-3-3z" fill="#3a6ad0" stroke="#10204a" stroke-width="1.5"/><path d="M9 23h16v3H9z" fill="#f4e2b8"/><circle cx="16" cy="14" r="4" fill="none" stroke="#bfe0ff" stroke-width="1.5"/>`),
  tome_l: svg(`<path d="M5 5h18a3 3 0 0 1 3 3v19H8a3 3 0 0 1-3-3z" fill="#8a2ad0" stroke="#2a0a4a" stroke-width="1.5"/><path d="M8 24h18v3H8z" fill="#f4e2b8"/><path d="M16 9l2 4 4 .5-3 3 .8 4.2L16 18.6 12.2 20.7 13 16.5l-3-3 4-.5z" fill="#ffe27a"/>`),
  exp: svg(`<circle cx="16" cy="16" r="13" fill="#2a8a4a" stroke="#0a3a1a" stroke-width="1.5"/><text x="16" y="20.5" font-size="11" text-anchor="middle" fill="#eaffd8" font-family="Cinzel,serif" font-weight="700">EXP</text>`),
  // ---- navigation
  navSummon: svg(`<circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 5l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="currentColor"/>`),
  navChars: svg(`<path d="M16 3c5 0 8 3.5 8 8.5V16l-3 2v4h-10v-4l-3-2v-4.5C8 6.5 11 3 16 3z" fill="currentColor"/><path d="M11 12h10v3H11z" fill="#120e24"/><path d="M8 29c1-4 4-6 8-6s7 2 8 6z" fill="currentColor"/>`),
  navAdventure: svg(`<path d="M4 7l8-3 8 3 8-3v21l-8 3-8-3-8 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 4v21M20 7v21" stroke="currentColor" stroke-width="1.6"/><path d="M14 13l2 2 2-2M14 17l4-4" stroke="currentColor" stroke-width="1.6"/>`),
  navTower: svg(`<path d="M10 29V12l-2-3V5h3v2h2V5h6v2h2V5h3v4l-2 3v17z" fill="currentColor"/><path d="M14 29v-5a2 2 0 0 1 4 0v5M15 14h2v4h-2z" fill="#120e24"/>`),
  navInventory: svg(`<path d="M9 10h14l2 18H7z" fill="currentColor"/><path d="M12 10V8a4 4 0 0 1 8 0v2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 16h10" stroke="#120e24" stroke-width="2"/>`),
  gear: svg(`<path d="M16 10a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm11 8.2v-4.4l-3.1-.6a8 8 0 0 0-1-2.3l1.8-2.6-3.1-3.1-2.6 1.8a8 8 0 0 0-2.3-1L16.2 3h-4.4l-.6 3.1a8 8 0 0 0-2.3 1L6.3 5.2 3.2 8.3 5 10.9a8 8 0 0 0-1 2.3L1 13.8v4.4l3.1.6a8 8 0 0 0 1 2.3l-1.8 2.6 3.1 3.1 2.6-1.8a8 8 0 0 0 2.3 1l.6 3h4.4l.6-3.1a8 8 0 0 0 2.3-1l2.6 1.8 3.1-3.1-1.8-2.6a8 8 0 0 0 1-2.3z" fill="currentColor" fill-rule="evenodd" transform="translate(1 1) scale(.94)"/>`),
  back: svg(`<path d="M20 5 9 16l11 11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  lock: svg(`<rect x="7" y="14" width="18" height="14" rx="3" fill="currentColor"/><path d="M11 14v-4a5 5 0 0 1 10 0v4" fill="none" stroke="currentColor" stroke-width="2.6"/>`),
  skull: svg(`<path d="M16 4C9.5 4 5 8.5 5 14c0 3.5 1.7 6 4 7.4V26h3v-2h2v2h4v-2h2v2h3v-4.6c2.3-1.4 4-3.9 4-7.4C27 8.5 22.5 4 16 4z" fill="currentColor"/><circle cx="11.5" cy="14.5" r="3" fill="#2a0a10"/><circle cx="20.5" cy="14.5" r="3" fill="#2a0a10"/><path d="M15 19h2l-1 2.5z" fill="#2a0a10"/>`),
  star: svg(`<path d="M16 3l3.9 8.3 9.1 1-6.8 6.2 1.9 9L16 23l-8.1 4.5 1.9-9L3 12.3l9.1-1z" fill="currentColor"/>`),
  check: svg(`<path d="M6 17l6 6L26 9" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`),
  sword: svg(`<path d="M25 3h4v4L14 22l-4-4z" fill="currentColor"/><path d="M7 17l8 8-2 2-2-2-4 4-2-2 4-4-2-2z" fill="currentColor"/>`),
  info: svg(`<circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M16 14v9" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="9.5" r="2" fill="currentColor"/>`),
  wheel: svg(`<circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 4a12 12 0 0 1 12 12M28 16a12 12 0 0 1-12 12" stroke="#ffe27a" stroke-width="2" fill="none"/><path d="M26 11l2 5 3-4" fill="none" stroke="#ffe27a" stroke-width="2"/>`),
  play: svg(`<path d="M10 6l16 10-16 10z" fill="currentColor"/>`),
};

export type IconName = keyof typeof ICON;

export const ITEM_ICON: Record<string, string> = {
  starstone: ICON.starstone,
  gold: ICON.gold,
  scroll: ICON.scroll,
  prism: ICON.prism,
  tome_s: ICON.tome_s,
  tome_l: ICON.tome_l,
  exp: ICON.exp,
};
