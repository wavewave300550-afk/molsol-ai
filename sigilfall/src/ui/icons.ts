/** Inline SVG icons (no external assets). UI glyphs use currentColor; items carry their own colours. */
import type { Race } from '../data/races';

const svg = (body: string, vb = '0 0 32 32', cls = '') => `<svg class="svgi${cls ? ' ' + cls : ''}" viewBox="${vb}" aria-hidden="true">${body}</svg>`;
const line = (d: string, w = 2.6) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

export const ICON = {
  // ---------------------------------------------------------------- items / currencies
  starstone: svg(`<defs><linearGradient id="i-ss" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#ffb6f4"/><stop offset=".7" stop-color="#9a6bff"/><stop offset="1" stop-color="#4a2cc8"/></linearGradient></defs>
    <path d="M16 1.5 26.5 11 16 30.5 5.5 11Z" fill="url(#i-ss)" stroke="#3a1a7a" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M5.5 11h21M16 1.5 12 11l4 19.5L20 11Z" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width=".9"/>
    <path d="M9 9.5 12.5 5" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>`),
  gold: svg(`<defs><radialGradient id="i-gd" cx=".35" cy=".3"><stop offset="0" stop-color="#fff7c8"/><stop offset=".55" stop-color="#f5c04a"/><stop offset="1" stop-color="#a86812"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.5" fill="url(#i-gd)" stroke="#6a3c08" stroke-width="1.3"/>
    <circle cx="16" cy="16" r="9.6" fill="none" stroke="#fff0b0" stroke-opacity=".8" stroke-width="1.1"/>
    <path d="M16 9.2l1.9 4.4 4.7.4-3.6 3.1 1.1 4.6-4.1-2.5-4.1 2.5 1.1-4.6-3.6-3.1 4.7-.4z" fill="#fff6cf" stroke="#9a5a10" stroke-width=".8"/>`),
  scroll: svg(`<defs><linearGradient id="i-sc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8e4"/><stop offset="1" stop-color="#ead2a0"/></linearGradient></defs>
    <rect x="7" y="7" width="18" height="18" rx="1.5" fill="url(#i-sc)" stroke="#7a5420" stroke-width="1.3"/>
    <rect x="4" y="4.5" width="24" height="5" rx="2.5" fill="#d9a54a" stroke="#7a5420" stroke-width="1.3"/>
    <rect x="4" y="22.5" width="24" height="5" rx="2.5" fill="#d9a54a" stroke="#7a5420" stroke-width="1.3"/>
    <circle cx="16" cy="16" r="4.2" fill="none" stroke="#e0508c" stroke-width="1.4"/><path d="M16 11.8v8.4M11.8 16h8.4" stroke="#e0508c" stroke-width="1.1"/>
    <circle cx="16" cy="16" r="1.6" fill="#ff7ab0"/>`),
  prism: svg(`<defs><linearGradient id="i-pr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8ff6ff"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#ff7ad8"/></linearGradient></defs>
    <path d="M16 2 28 12 22 29H10L4 12Z" fill="url(#i-pr)" stroke="#5a2a7a" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M4 12h24M16 2l-6 10 6 17 6-17z" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width=".9"/>`),
  tome_s: svg(`<defs><linearGradient id="i-t1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cc4ff"/><stop offset="1" stop-color="#2c5fc8"/></linearGradient></defs>
    <path d="M7 4h15.5A3.5 3.5 0 0 1 26 7.5V27H10.5A3.5 3.5 0 0 1 7 23.5z" fill="url(#i-t1)" stroke="#132a6a" stroke-width="1.3"/>
    <path d="M10.5 23H26v4H10.5a2 2 0 0 1 0-4z" fill="#fbf1d8" stroke="#132a6a" stroke-width="1"/>
    <circle cx="16.5" cy="13.5" r="4.6" fill="none" stroke="#fff3c0" stroke-width="1.4"/><path d="M16.5 9.4v8.2M12.4 13.5h8.2" stroke="#fff3c0" stroke-width="1"/>
    <path d="M7 4l4 0 0 4z M26 7.5 22.5 4" fill="#f0c860"/>`),
  tome_l: svg(`<defs><linearGradient id="i-t2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d89aff"/><stop offset="1" stop-color="#6a22c0"/></linearGradient></defs>
    <path d="M6 3h17a3.5 3.5 0 0 1 3.5 3.5V28H9.5A3.5 3.5 0 0 1 6 24.5z" fill="url(#i-t2)" stroke="#2c0a5a" stroke-width="1.3"/>
    <path d="M9.5 24H26.5v4H9.5a2 2 0 0 1 0-4z" fill="#fbf1d8" stroke="#2c0a5a" stroke-width="1"/>
    <path d="M16.3 7.5l1.9 3.9 4.2.6-3 3 .7 4.2-3.8-2-3.8 2 .7-4.2-3-3 4.2-.6z" fill="#ffe27a" stroke="#8a5a10" stroke-width=".8"/>
    <path d="M6 3h4l-4 4zM26.5 6.5 23 3h3.5z" fill="#ffd45a"/>`),
  exp: svg(`<defs><radialGradient id="i-xp" cx=".35" cy=".3"><stop offset="0" stop-color="#c8ffb0"/><stop offset="1" stop-color="#1f8a4a"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.5" fill="url(#i-xp)" stroke="#0a4a22" stroke-width="1.3"/>
    <text x="16" y="20.3" font-size="10.5" text-anchor="middle" fill="#fff" font-family="Nunito Variable,Nunito,sans-serif" font-weight="900">EXP</text>`),
  // ---------------------------------------------------------------- navigation
  navSummon: svg(`<circle cx="16" cy="16" r="11.5" fill="none" stroke="currentColor" stroke-width="1.8" opacity=".6"/><path d="M16 3.5l2.8 9.7 9.7 2.8-9.7 2.8-2.8 9.7-2.8-9.7L3.5 16l9.7-2.8z" fill="currentColor"/>`),
  navChars: svg(`<path d="M16 3.5c4.7 0 7.6 3.3 7.6 7.9 0 4.7-3.3 8.4-7.6 8.4s-7.6-3.7-7.6-8.4c0-4.6 2.9-7.9 7.6-7.9z" fill="currentColor"/><path d="M5.5 28.5c.8-4.6 4.8-7.4 10.5-7.4s9.7 2.8 10.5 7.4z" fill="currentColor"/><path d="M10 9.5c2.5 1.6 9.5 1.6 12 0" stroke="#000" stroke-opacity=".35" stroke-width="1.6" fill="none"/>`),
  navAdventure: svg(`<path d="M3.5 7.5 11.5 4l9 3.5 8-3.5v20.5l-8 3.5-9-3.5-8 3.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M11.5 4v20.5M20.5 7.5V28" stroke="currentColor" stroke-width="2"/><path d="M14 13.5l2.5 2.5M16.5 13.5 14 16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`),
  navTower: svg(`<path d="M10.5 29.5V13L8 9.5V4.5h3v2.2h2.2V4.5h5.6v2.2H21V4.5h3v5L21.5 13v16.5z" fill="currentColor"/><path d="M14 29.5v-5a2 2 0 0 1 4 0v5" fill="#000" fill-opacity=".35"/><path d="M15 14.5h2v4h-2z" fill="#000" fill-opacity=".35"/>`),
  navInventory: svg(`<path d="M7.5 11h17l1.6 17.5H5.9z" fill="currentColor"/><path d="M11.5 11V8.5a4.5 4.5 0 0 1 9 0V11" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M10.5 17h11" stroke="#000" stroke-opacity=".35" stroke-width="2"/>`),
  // ---------------------------------------------------------------- UI glyphs
  gear: svg(`<path fill-rule="evenodd" d="M13.6 2.5h4.8l.7 3.4a10.5 10.5 0 0 1 2.6 1.5l3.3-1.1 2.4 4.2-2.6 2.3a10.6 10.6 0 0 1 0 3l2.6 2.3-2.4 4.2-3.3-1.1a10.5 10.5 0 0 1-2.6 1.5l-.7 3.4h-4.8l-.7-3.4a10.5 10.5 0 0 1-2.6-1.5l-3.3 1.1-2.4-4.2 2.6-2.3a10.6 10.6 0 0 1 0-3L4.6 10.5 7 6.3l3.3 1.1a10.5 10.5 0 0 1 2.6-1.5zM16 11.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z" fill="currentColor"/>`),
  back: svg(line('M20 5 9 16l11 11', 3.2)),
  close: svg(line('M8 8l16 16M24 8 8 24', 3)),
  plus: svg(line('M16 7v18M7 16h18', 3.2)),
  minus: svg(line('M7 16h18', 3.2)),
  chevL: svg(line('M19 7 10 16l9 9', 3.2)),
  chevR: svg(line('M13 7l9 9-9 9', 3.2)),
  lock: svg(`<rect x="7" y="14" width="18" height="14" rx="3.5" fill="currentColor"/><path d="M11 14v-3.5a5 5 0 0 1 10 0V14" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="16" cy="20.5" r="2" fill="#000" fill-opacity=".35"/>`),
  skull: svg(`<path d="M16 3.5C9.6 3.5 5 8 5 13.8c0 3.6 1.8 6.2 4 7.6v5.1h3v-2.2h2v2.2h4v-2.2h2v2.2h3v-5.1c2.2-1.4 4-4 4-7.6C27 8 22.4 3.5 16 3.5z" fill="currentColor"/><circle cx="11.5" cy="14.5" r="3" fill="#000" fill-opacity=".55"/><circle cx="20.5" cy="14.5" r="3" fill="#000" fill-opacity=".55"/><path d="M16 17.5l-1.6 3h3.2z" fill="#000" fill-opacity=".55"/>`),
  crown: svg(`<path d="M4 10l6 5 6-9 6 9 6-5-2.5 15h-19z" fill="currentColor"/><rect x="6.5" y="25.5" width="19" height="3" rx="1" fill="currentColor"/>`),
  star: svg(`<path d="M16 2.8l3.9 8.3 9.1 1.1-6.7 6.2 1.8 9L16 23l-8.1 4.4 1.8-9-6.7-6.2 9.1-1.1z" fill="currentColor"/>`),
  check: svg(line('M6.5 16.5l6 6L25.5 9', 4)),
  sword: svg(`<path d="M25.5 3.5h3v3L14 21l-3-3z" fill="currentColor"/><path d="M7 16.5l8.5 8.5-2 2-2.2-2.2-4.3 4.3-2-2 4.3-4.3L7 18.5z" fill="currentColor"/>`),
  info: svg(`<circle cx="16" cy="16" r="12.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M16 14.5v8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="10" r="1.9" fill="currentColor"/>`),
  wheel: svg(`<circle cx="16" cy="16" r="11.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 4.5a11.5 11.5 0 0 1 11.5 11.5" stroke="#ffcf5a" stroke-width="2.6" fill="none"/><path d="M27.5 16 25 13.2M27.5 16l2.8-2.6" stroke="#ffcf5a" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="16" r="3.5" fill="currentColor"/>`),
  play: svg(`<path d="M10 5.5l16 10.5-16 10.5z" fill="currentColor"/>`),
  team: svg(`<circle cx="11" cy="10.5" r="4.5" fill="currentColor"/><circle cx="22" cy="12" r="3.8" fill="currentColor" opacity=".75"/><path d="M2.5 26c.8-5 4.3-7.6 8.5-7.6s7.7 2.6 8.5 7.6z" fill="currentColor"/><path d="M18 19.5c1.2-.9 2.6-1.4 4-1.4 3.6 0 6.5 2.3 7.2 6.6H20z" fill="currentColor" opacity=".75"/>`),
  music: svg(`<path d="M12 23.5V7l14-3.5v16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><ellipse cx="8.5" cy="23.5" rx="4" ry="3.2" fill="currentColor"/><ellipse cx="22.5" cy="19.5" rx="4" ry="3.2" fill="currentColor"/>`),
  sound: svg(`<path d="M4.5 12h5l7-6v20l-7-6h-5z" fill="currentColor"/><path d="M21 11a6.5 6.5 0 0 1 0 10M24.5 7.5a11.5 11.5 0 0 1 0 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`),
  save: svg(`<path d="M16 3 27 9v14l-11 6-11-6V9z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M16 3v26M5 9l11 6 11-6" fill="none" stroke="currentColor" stroke-width="1.8" opacity=".7"/>`),
  book: svg(`<path d="M4 6.5c4-1.5 8-1 12 1.5 4-2.5 8-3 12-1.5v19c-4-1.5-8-1-12 1.5-4-2.5-8-3-12-1.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 8v19" stroke="currentColor" stroke-width="2"/>`),
  swords: svg(`<path d="M5 3.5h3.2l13 13-2.6 2.6-13-13zM26.8 3.5H23.6l-13 13 2.6 2.6 13-13z" fill="currentColor"/><path d="M8.2 19.5l4.3 4.3-1.9 1.9-1.6-1.6-3.3 3.3-1.6-1.6 3.3-3.3-1.6-1.6zM23.8 19.5l-4.3 4.3 1.9 1.9 1.6-1.6 3.3 3.3 1.6-1.6-3.3-3.3 1.6-1.6z" fill="currentColor"/>`),
  speed: svg(`<path d="M4.5 7.5l11 8.5-11 8.5zM16.5 7.5l11 8.5-11 8.5z" fill="currentColor"/>`),
  gift: svg(`<rect x="5" y="12" width="22" height="16" rx="2" fill="currentColor"/><rect x="3.5" y="8" width="25" height="5.5" rx="1.5" fill="currentColor"/><path d="M16 8v20" stroke="#000" stroke-opacity=".35" stroke-width="3"/><path d="M16 8c-2-4.5-8-5-8-1.5S13 8 16 8c3 0 8 .5 8-1.5S18 3.5 16 8z" fill="none" stroke="currentColor" stroke-width="2"/>`),
  hourglass: svg(`<path d="M8 3.5h16M8 28.5h16M10 3.5c0 7 6 8.5 6 12.5s-6 5.5-6 12.5M22 3.5c0 7-6 8.5-6 12.5s6 5.5 6 12.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M12.5 26c1-3 2.4-4 3.5-4.6 1.1.6 2.5 1.6 3.5 4.6z" fill="currentColor"/>`),
  sparkle: svg(`<path d="M16 2.5l2.6 8.4 8.4 2.6-8.4 2.6L16 24.5l-2.6-8.4L5 13.5l8.4-2.6z" fill="currentColor"/><path d="M25.5 21.5l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="currentColor"/>`),
  retry: svg(line('M25 15.5A9.5 9.5 0 1 1 21.7 8.3M25.5 4v6h-6', 3)),
  map: svg(`<path d="M3.5 7.5 11.5 4l9 3.5 8-3.5v20.5l-8 3.5-9-3.5-8 3.5z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M11.5 4v20.5M20.5 7.5V28" stroke="currentColor" stroke-width="2"/>`),
  up: svg(`<path d="M16 5l10 12h-6v10h-8V17H6z" fill="currentColor"/>`),
  heart: svg(`<path d="M16 27.5S3.5 20 3.5 11.5A6.5 6.5 0 0 1 16 8.4a6.5 6.5 0 0 1 12.5 3.1C28.5 20 16 27.5 16 27.5z" fill="currentColor"/>`),
  bolt: svg(`<path d="M18.5 2.5 6.5 18h8l-2 11.5L25.5 13h-8.5z" fill="currentColor"/>`),
  shield: svg(`<path d="M16 3l11 4.2v7.5C27 22 22 27 16 29.5 10 27 5 22 5 14.7V7.2z" fill="currentColor"/>`),
  flame: svg(`<path d="M16 2.5c.8 4.8 7.5 7.2 7.5 15.2a7.5 7.5 0 0 1-15 0c0-4 2-6.4 3.3-8.2.4 3 2 4.4 3.2 4.4-1-4.3 0-8.3 1-11.4z" fill="currentColor"/>`),
  regen: svg(`<path d="M13 4h6v9h9v6h-9v9h-6v-9H4v-6h9z" fill="currentColor"/>`),
  stun: svg(`<path d="M16 3l2.6 7.4L26 13l-7.4 2.6L16 23l-2.6-7.4L6 13l7.4-2.6z" fill="currentColor"/><circle cx="25" cy="25" r="3" fill="currentColor"/><circle cx="7" cy="24" r="2.2" fill="currentColor"/>`),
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

/** Item rarity tiers used for frames and glows. */
export const ITEM_RARITY: Record<string, 'common' | 'rare' | 'epic' | 'legend'> = {
  gold: 'common', exp: 'common', tome_s: 'rare', starstone: 'epic', scroll: 'epic', tome_l: 'legend', prism: 'legend',
};

/** Race emblems (single colour, use `color:` to tint). */
export const RACE_ICON: Record<Race, string> = {
  human: svg(`<path fill-rule="evenodd" d="M16 2.5l11 4.3v8.3c0 7.4-5 12-11 14.4C10 27.1 5 22.5 5 15.1V6.8zM14.6 8v6.6H9.4v2.8h5.2V25h2.8v-7.6h5.2v-2.8h-5.2V8z" fill="currentColor"/>`),
  dragon: svg(`<path d="M16 2c1 5 7.6 7.4 7.6 15.6a7.6 7.6 0 0 1-15.2 0c0-4.2 2.1-6.6 3.4-8.4.4 3.1 2 4.5 3.2 4.5C14 9.4 15 5.3 16 2z" fill="currentColor"/><path d="M16 15.5c.6 2.4 3.4 3.4 3.4 6.6a3.4 3.4 0 0 1-6.8 0c0-1.6.8-2.6 1.4-3.3.3 1 .8 1.5 1.4 1.5-.4-1.7 0-3.4.6-4.8z" fill="#fff" fill-opacity=".55"/>`),
  beast: svg(`<ellipse cx="16" cy="21.5" rx="7.2" ry="6.2" fill="currentColor"/><ellipse cx="7" cy="13.5" rx="2.9" ry="3.6" fill="currentColor" transform="rotate(-18 7 13.5)"/><ellipse cx="12.3" cy="8" rx="2.9" ry="3.8" fill="currentColor" transform="rotate(-6 12.3 8)"/><ellipse cx="19.7" cy="8" rx="2.9" ry="3.8" fill="currentColor" transform="rotate(6 19.7 8)"/><ellipse cx="25" cy="13.5" rx="2.9" ry="3.6" fill="currentColor" transform="rotate(18 25 13.5)"/>`),
  ghost: svg(`<path fill-rule="evenodd" d="M16 3a9.5 9.5 0 0 1 9.5 9.5v16l-3.2-2.4-3.1 2.4-3.2-2.4-3.2 2.4-3.1-2.4-3.2 2.4v-16A9.5 9.5 0 0 1 16 3zm-3.6 8.2a1.9 2.4 0 1 0 0 4.8 1.9 2.4 0 0 0 0-4.8zm7.2 0a1.9 2.4 0 1 0 0 4.8 1.9 2.4 0 0 0 0-4.8z" fill="currentColor"/>`),
  light: svg(`<circle cx="16" cy="16" r="6.2" fill="currentColor"/><path d="M16 2.5v5M16 24.5v5M2.5 16h5M24.5 16h5M6.5 6.5l3.5 3.5M22 22l3.5 3.5M25.5 6.5 22 10M10 22l-3.5 3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`),
  dark: svg(`<path d="M19.5 3a13 13 0 1 0 9.7 21.2A11 11 0 0 1 19.5 3z" fill="currentColor"/><path d="M23 7.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z" fill="currentColor"/>`),
  dimension: svg(`<path d="M16 2l3.7 10.3L30 16l-10.3 3.7L16 30l-3.7-10.3L2 16l10.3-3.7z" fill="currentColor"/><circle cx="16" cy="16" r="3" fill="#fff" fill-opacity=".7"/>`),
};

/** Status-effect icons for battle chips. */
export const STATUS_ICON: Record<string, string> = {
  burn: ICON.flame, stun: ICON.stun, regen: ICON.regen, shield: ICON.shield, buff: ICON.up, debuff: ICON.up,
};
