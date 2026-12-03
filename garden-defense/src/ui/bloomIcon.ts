let uid = 0;

/**
 * The Bloom Energy icon: a golden-green glowing bud with two loose petals,
 * drawn to match the 3D collectible. Every copy gets its own gradient ids
 * (gradients shared by id break when the first copy is hidden).
 */
export function bloomIcon(detail: "full" | "mini" = "full"): string {
  const id = `bloom${++uid}`;
  const glow =
    detail === "full"
      ? `<circle cx="24" cy="24" r="22" fill="url(#${id}g)"/>
  <path d="M9.5 15.5c2.6-2.2 5.6-1.6 6.6.2-2.4 1.9-5 1.9-6.6-.2z" fill="url(#${id}p)" stroke="#6d8d22" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M38.8 33.5c-1.2 3.1-4 4.2-5.9 3.1 1-2.8 3.4-4.1 5.9-3.1z" fill="url(#${id}p)" stroke="#6d8d22" stroke-width="1.2" stroke-linejoin="round"/>`
      : "";
  return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="${id}g" cx="50%" cy="46%" r="50%">
      <stop offset="0" stop-color="#fff7b8" stop-opacity="0.95"/>
      <stop offset="0.55" stop-color="#f7f08a" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#e9f28a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff2a6"/>
      <stop offset="0.32" stop-color="#ffd23f"/>
      <stop offset="0.68" stop-color="#bddc48"/>
      <stop offset="1" stop-color="#5aa83c"/>
    </linearGradient>
    <linearGradient id="${id}p" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffe46a"/>
      <stop offset="1" stop-color="#cfe45a"/>
    </linearGradient>
  </defs>
  ${glow}
  <path d="M24 7.5c6.4 5 9.6 12.2 8.4 19.6-.8 5.2-4 9.2-8.4 9.2s-7.6-4-8.4-9.2C14.4 19.7 17.6 12.5 24 7.5z" fill="url(#${id}b)" stroke="#5c7f1f" stroke-width="2" stroke-linejoin="round"/>
  <path d="M24 7.8c-3.4 6-4.4 13.6-2.6 21.4M24 7.8c3 5.6 4.2 12.4 3 19.4" fill="none" stroke="#c9a51e" stroke-width="1.4" stroke-linecap="round" opacity="0.75"/>
  <ellipse cx="20.6" cy="17.5" rx="1.9" ry="3.6" fill="#fffbe2" opacity="0.85" transform="rotate(14 20.6 17.5)"/>
  <path d="M24 36.2c-2.8.6-6.4-.2-8.6-3 2.8-.6 5.6-.2 8.6 1.6 3-1.8 5.8-2.2 8.6-1.6-2.2 2.8-5.8 3.6-8.6 3z" fill="#4f9e38" stroke="#3a7a2b" stroke-width="1.4" stroke-linejoin="round"/>
  <path d="M24 36.6c0 2.6 1.2 4.2 3.6 4.6" fill="none" stroke="#3a7a2b" stroke-width="2" stroke-linecap="round"/>
</svg>`;
}
