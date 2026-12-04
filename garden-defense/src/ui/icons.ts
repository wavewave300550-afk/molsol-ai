/**
 * Small inline SVG icons shared by the HUD and the menu screens. Flat fills
 * only (no gradient ids), so any number of copies can be on the page.
 */

const svg = (viewBox: string, body: string, cls = "") =>
  `<svg viewBox="${viewBox}"${cls ? ` class="${cls}"` : ""} aria-hidden="true" focusable="false">${body}</svg>`;

export const SPROUT_ICON = svg(
  "0 0 32 32",
  `<path d="M16 29V15" stroke="#3f9e3f" stroke-width="3.2" stroke-linecap="round" fill="none"/>
  <path d="M16 17C16 10 11 6.5 4.5 7c0 7 4.5 10.5 11.5 10z" fill="#7fd65a" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
  <path d="M16 14.5c0-6 4.5-9.5 11.5-9.5 0 6.8-4.6 10-11.5 9.5z" fill="#9be86d" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>`,
);

export const SOUND_ON = svg(
  "0 0 24 24",
  `<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
);

export const SOUND_OFF = svg(
  "0 0 24 24",
  `<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
);

export const MUSIC_ICON = svg(
  "0 0 24 24",
  `<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  <ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.3" fill="currentColor"/>
  <ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.3" fill="currentColor"/>`,
);

/** The shovel card's picture: a painted garden spade digging into a clump of soil. */
export const SHOVEL_ART = svg(
  "0 0 48 48",
  `<ellipse cx="18" cy="41" rx="15" ry="4.6" fill="#7a4c2c"/>
  <path d="M6 40.5c2-4.5 7-6.5 12-6.3 5 .2 9.6 2.4 11.4 6.3z" fill="#92633f"/>
  <circle cx="11" cy="37.5" r="1.4" fill="#6c4428"/><circle cx="24" cy="36.8" r="1.1" fill="#6c4428"/>
  <path d="M27.4 21.2 39.6 9" stroke="#8a5a2e" stroke-width="5.6" stroke-linecap="round"/>
  <path d="M27.4 21.2 39.6 9" stroke="#c9894a" stroke-width="3.6" stroke-linecap="round"/>
  <path d="M35.6 13 39.6 9" stroke="#3f9b4f" stroke-width="4.4" stroke-linecap="round"/>
  <path d="M37.2 5.2a4.3 4.3 0 0 1 6.1 6.1" fill="none" stroke="#2f7a3c" stroke-width="5" stroke-linecap="round"/>
  <path d="M37.2 5.2a4.3 4.3 0 0 1 6.1 6.1" fill="none" stroke="#3f9b4f" stroke-width="3" stroke-linecap="round"/>
  <path d="M25 19.4l4.2 4.2-2 2-4.2-4.2z" fill="#5f6f7a"/>
  <path d="M12.3 35.7c-3.4-3.4-2.7-9.5 1.5-13.7l6.6-6.6 9.8 9.8-6.6 6.6c-4.2 4.2-8 6.3-11.3 3.9z" fill="#5f6f7a"/>
  <path d="M13.4 34.2c-2.6-2.6-2.1-7.6 1.4-11.1l5.6-5.6 7.6 7.6-5.6 5.6c-3.5 3.5-6.6 5.2-9 3.5z" fill="#c2ced6"/>
  <path d="M15.6 24.6l4.6-4.6" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>`,
);

export const GEAR_ICON = svg(
  "0 0 24 24",
  `<path d="M12 2.8l1.6 2.4 2.8-.7.7 2.8 2.4 1.6-1.2 2.6 1.2 2.6-2.4 1.6-.7 2.8-2.8-.7L12 21.2l-1.6-2.4-2.8.7-.7-2.8-2.4-1.6L5.7 12 4.5 9.4l2.4-1.6.7-2.8 2.8.7z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
  <circle cx="12" cy="12" r="3.2" fill="#fffdf4"/>`,
);

export const PAUSE_ICON = svg(
  "0 0 24 24",
  `<rect x="6" y="5" width="4.2" height="14" rx="1.6" fill="currentColor"/>
  <rect x="13.8" y="5" width="4.2" height="14" rx="1.6" fill="currentColor"/>`,
);

export const PLAY_ICON = svg(
  "0 0 24 24",
  `<path d="M8.2 5.6c0-1 1.1-1.6 1.9-1.1l9.1 6.4c.7.5.7 1.6 0 2.1l-9.1 6.4c-.8.6-1.9 0-1.9-1z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`,
);

export const RESTART_ICON = svg(
  "0 0 24 24",
  `<path d="M18.4 9.2A7 7 0 1 0 19 14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M19.6 4.6v5.2h-5.2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
);

export const LEVELS_ICON = svg(
  "0 0 24 24",
  `<rect x="4" y="4" width="6.6" height="6.6" rx="2" fill="currentColor"/>
  <rect x="13.4" y="4" width="6.6" height="6.6" rx="2" fill="currentColor"/>
  <rect x="4" y="13.4" width="6.6" height="6.6" rx="2" fill="currentColor"/>
  <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="2" fill="currentColor"/>`,
);

export const NEXT_ICON = svg(
  "0 0 24 24",
  `<path d="M5 12h12.5M12.5 6.5 18 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
);

export const LOCK_ICON = svg(
  "0 0 24 24",
  `<path d="M7.6 10.4V8.2a4.4 4.4 0 0 1 8.8 0v2.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="5" y="10.2" width="14" height="10.4" rx="3" fill="currentColor"/>
  <circle cx="12" cy="14.6" r="1.6" fill="#fff" opacity="0.85"/>
  <path d="M12 15.4v2.2" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>`,
);

/** A golden Bloom flower (the level rating); `empty` is its unearned outline. */
export function flowerIcon(empty = false): string {
  const petal = empty ? "#efe8d6" : "#ffd84a";
  const edge = empty ? "#cfc3a4" : "#d08a10";
  const heart = empty ? "#e2d8bd" : "#ff9a3c";
  const heartEdge = empty ? "#c9bc9b" : "#c4611a";
  let petals = "";
  for (let i = 0; i < 5; i++) {
    petals += `<ellipse cx="0" cy="-6.6" rx="4.1" ry="5.6" transform="rotate(${i * 72})"/>`;
  }
  return svg(
    "0 0 32 32",
    `<g transform="translate(16 16.6)">
    <g fill="${petal}" stroke="${edge}" stroke-width="1.5">${petals}</g>
    ${empty ? "" : `<g fill="#fff6c4" opacity="0.8">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="-1.2" cy="-7.6" rx="1.2" ry="2.2" transform="rotate(${a})"/>`).join("")}</g>`}
    <circle r="4.2" fill="${heart}" stroke="${heartEdge}" stroke-width="1.5"/>
    ${empty ? "" : `<circle cx="-1.3" cy="-1.4" r="1.2" fill="#ffe2a8"/>`}
  </g>`,
    empty ? "flower flower-empty" : "flower",
  );
}

/** The Wanderer's head, for the wave meter. */
export const WANDERER_HEAD = svg(
  "0 0 32 32",
  `<path d="M6.6 16.2c-.4-6.6 3.8-11.4 9.6-11.4 5.6 0 9.8 4.4 9.6 10.8-.2 6-4.2 11-9.8 11-5.4 0-9.1-4.6-9.4-10.4z" fill="#93ab82" stroke="#4d5a45" stroke-width="1.8" stroke-linejoin="round"/>
  <path d="M9.8 9.4c.9-2.9 3.6-4.4 6.2-3.3.8-1.9 3.6-2.3 5.4-.6" fill="none" stroke="#3a4131" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M9.4 18.4c.8 1.2 2.4 1.6 3.8 1.1M18.8 18.2c1 .9 2.4 1 3.4.4" fill="none" stroke="#8f88a2" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="12.4" cy="14.6" r="3.4" fill="#f6dc3f" stroke="#4d5a45" stroke-width="1.3"/>
  <circle cx="20.6" cy="14" r="2.7" fill="#f6dc3f" stroke="#4d5a45" stroke-width="1.3"/>
  <circle cx="12.9" cy="15.1" r="1.35" fill="#251f2e"/>
  <circle cx="20.2" cy="14.5" r="1.05" fill="#251f2e"/>
  <path d="M12.2 22.2c2.5 1.1 5.4 1 8-.5" fill="none" stroke="#3a2330" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M14.4 21.5v2.1M17 21.8v2.1M19.4 21.2v1.9" stroke="#3a2330" stroke-width="1.1" stroke-linecap="round"/>`,
);

/** A pennant: where a big wave starts on the wave meter. */
export const FLAG_ICON = svg(
  "0 0 20 26",
  `<path d="M5 24.5V3" stroke="#6b4b2a" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M6 3.6c4.2-1.8 6.6 1.8 11.2 0v8.4c-4.6 1.8-7-1.8-11.2 0z" fill="currentColor" stroke="#9c3a22" stroke-width="1.5" stroke-linejoin="round"/>`,
);

/** A wilted sprout, for the defeat screen. */
export const WILTED_SPROUT = svg(
  "0 0 64 64",
  `<path d="M14 54c6-3 30-3 36 0" fill="none" stroke="#8a5a36" stroke-width="5" stroke-linecap="round"/>
  <path d="M32 52c0-10 1-18 6-24" fill="none" stroke="#5f9b3a" stroke-width="4" stroke-linecap="round"/>
  <path d="M38 28c-2 6-10 9-16 6 0-6 8-10 16-6z" fill="#a4c46c" stroke="#5f8a34" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M38.5 28c5 1 8 6 6.5 12-5.5-.4-8.2-6-6.5-12z" fill="#b9cf7c" stroke="#5f8a34" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M27.6 31.8c-1.2-1-2.6-1.2-3.8-.6M30.8 33.4c.6-.7.8-1.7.4-2.6" fill="none" stroke="#45632a" stroke-width="1.4" stroke-linecap="round"/>
  <circle cx="43.5" cy="45" r="1.8" fill="#8cc8f2"/>`,
);
