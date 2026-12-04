import type { LevelDefinition, LevelScene } from "../levels/types.ts";

interface ScenePalette {
  hillFar: string;
  hillNear: string;
  lawn: [string, string];
  fence: string;
  /** Sky decorations drawn behind the hills. */
  sky: (id: string) => string;
}

const cloud = (x: number, y: number, s: number, opacity = 0.9) =>
  `<g fill="#ffffff" opacity="${opacity}" transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="0" rx="11" ry="5.5"/><ellipse cx="-7" cy="1.5" rx="7" ry="4.2"/><ellipse cx="8" cy="1.8" rx="7.5" ry="4"/><ellipse cx="1" cy="-3.4" rx="6.5" ry="4.6"/>
  </g>`;

const sun = (id: string, x: number, y: number, r: number, core: string, halo: string) =>
  `<radialGradient id="${id}-sun" cx="0.5" cy="0.5" r="0.5">
     <stop offset="0" stop-color="${halo}" stop-opacity="0.9"/><stop offset="1" stop-color="${halo}" stop-opacity="0"/>
   </radialGradient>
   <circle cx="${x}" cy="${y}" r="${r * 2.6}" fill="url(#${id}-sun)"/>
   <circle cx="${x}" cy="${y}" r="${r}" fill="${core}"/>`;

const SCENES: Record<LevelScene, ScenePalette> = {
  morning: {
    hillFar: "#b4e29a",
    hillNear: "#8fd06f",
    lawn: ["#86c95e", "#78bd52"],
    fence: "#fffaf0",
    sky: (id) => sun(id, 42, 36, 12, "#fff6b0", "#fffbe0") + cloud(128, 26, 1) + cloud(176, 44, 0.7, 0.8),
  },
  noon: {
    hillFar: "#a5da84",
    hillNear: "#7fc45d",
    lawn: ["#80c457", "#71b84b"],
    fence: "#fffaf0",
    sky: (id) => sun(id, 152, 22, 11, "#ffe45c", "#fff3a8") + cloud(46, 28, 1.1) + cloud(98, 16, 0.75, 0.85) + cloud(188, 48, 0.6, 0.8),
  },
  party: {
    hillFar: "#bfe09a",
    hillNear: "#98d077",
    lawn: ["#8ccb62", "#7dbf55"],
    fence: "#fff6fb",
    sky: (id) => {
      // A string of party bunting swinging across the sky.
      const colours = ["#ff8fb3", "#ffd65a", "#7cc8ff", "#9be36d", "#c9a2ff"];
      let flags = "";
      for (let i = 0; i < 11; i++) {
        const x = 8 + i * 18.5;
        const y = 14 + Math.sin((i / 10) * Math.PI) * 13;
        flags += `<path d="M${x - 5.5} ${y}h11l-5.5 9z" fill="${colours[i % colours.length]}" stroke="#ffffff" stroke-width="0.8" stroke-linejoin="round"/>`;
      }
      return (
        sun(id, 168, 50, 9, "#ffe780", "#fff4c2") +
        `<path d="M0 12 Q100 40 200 12" fill="none" stroke="#ffffff" stroke-width="1.2" opacity="0.9"/>` +
        flags +
        cloud(46, 50, 0.7, 0.75)
      );
    },
  },
  sunset: {
    hillFar: "#d7b768",
    hillNear: "#a9bc57",
    lawn: ["#93bd52", "#86b049"],
    fence: "#fff1dc",
    sky: (id) =>
      sun(id, 104, 70, 21, "#ffb54a", "#ffd58f") +
      `<g fill="#fff3e0" opacity="0.75"><rect x="18" y="30" width="40" height="3.4" rx="1.7"/><rect x="30" y="38" width="26" height="3" rx="1.5"/><rect x="140" y="26" width="46" height="3.4" rx="1.7"/><rect x="150" y="34" width="28" height="3" rx="1.5"/></g>`,
  },
  dusk: {
    hillFar: "#9a8fc4",
    hillNear: "#6f9a6c",
    lawn: ["#679f55", "#5d944d"],
    fence: "#efe8ff",
    sky: (id) => {
      let stars = "";
      const spots = [
        [20, 14], [44, 30], [70, 10], [96, 26], [118, 12], [186, 16], [176, 44], [136, 36], [12, 44], [60, 48],
      ] as const;
      spots.forEach(([x, y], i) => {
        const r = i % 3 === 0 ? 1.6 : 1.05;
        stars += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fffbe8" opacity="${i % 2 ? 0.75 : 0.95}"/>`;
      });
      return (
        stars +
        `<radialGradient id="${id}-moon" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff7d6" stop-opacity="0.75"/><stop offset="1" stop-color="#fff7d6" stop-opacity="0"/></radialGradient>
        <circle cx="156" cy="26" r="26" fill="url(#${id}-moon)"/>
        <circle cx="156" cy="26" r="10.5" fill="#fff6d2"/>
        <circle cx="161.5" cy="22" r="9.4" fill="#c9b8ff" opacity="0.92"/>`
      );
    },
  },
  night: {
    hillFar: "#4e5f92",
    hillNear: "#3f6f58",
    lawn: ["#4f8a4a", "#477f43"],
    fence: "#dfe6ff",
    sky: (id) => {
      let stars = "";
      const spots = [
        [14, 10], [30, 26], [52, 8], [66, 34], [84, 16], [102, 30], [122, 8], [138, 22], [192, 12], [184, 40], [10, 40], [46, 46], [114, 46], [92, 4],
      ] as const;
      spots.forEach(([x, y], i) => {
        const r = i % 4 === 0 ? 1.7 : i % 2 ? 0.9 : 1.2;
        stars += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fffbe8" opacity="${i % 3 ? 0.7 : 1}"/>`;
      });
      // A full moon with soft craters, and fireflies over the lawn.
      return (
        stars +
        `<radialGradient id="${id}-moon" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff8dc" stop-opacity="0.6"/><stop offset="1" stop-color="#fff8dc" stop-opacity="0"/></radialGradient>
        <circle cx="160" cy="28" r="30" fill="url(#${id}-moon)"/>
        <circle cx="160" cy="28" r="12" fill="#fff4cf"/>
        <circle cx="156" cy="24" r="2.6" fill="#efe0b0"/><circle cx="164" cy="31" r="1.8" fill="#efe0b0"/><circle cx="163" cy="22" r="1.1" fill="#efe0b0"/>
        <g fill="#f6ff9a"><circle cx="96" cy="74" r="1.3"/><circle cx="122" cy="68" r="1"/><circle cx="58" cy="72" r="1.1"/><circle cx="182" cy="70" r="1.2"/></g>`
      );
    },
  },
  circus: {
    hillFar: "#b9dc90",
    hillNear: "#8fcb6b",
    lawn: ["#84c75b", "#76bb50"],
    fence: "#fff8ec",
    sky: (id) => {
      // The big top peeking over the hills: red and cream stripes, a pennant on its pole.
      let stripes = "";
      for (let i = 0; i < 6; i++) {
        const x0 = 112 + i * 10;
        stripes += `<path d="M140 24 L${x0} 62 L${x0 + 10} 62 Z" fill="${i % 2 ? "#fff3dc" : "#e8483f"}"/>`;
      }
      return (
        sun(id, 34, 30, 10, "#ffe45c", "#fff3a8") +
        cloud(78, 22, 0.9) +
        `<path d="M140 10v16" stroke="#6b4a2a" stroke-width="1.4"/><path d="M140 10l9 3-9 3z" fill="#ffd23f"/>` +
        stripes +
        `<path d="M108 62h64v8h-64z" fill="#c9302a"/><path d="M108 62q4 5 8 0t8 0 8 0 8 0 8 0 8 0 8 0 8 0" fill="#ffd23f" stroke="#c99a2a" stroke-width="0.5"/>` +
        `<path d="M2 16 Q50 34 100 14" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.9"/>` +
        [8, 24, 40, 56, 72, 88].map((x, i) => `<path d="M${x - 4} ${17 + Math.sin((i / 5) * Math.PI) * 9}h8l-4 7z" fill="${["#ff6b6b", "#ffd23f", "#4fb3ff", "#9be36d"][i % 4]}"/>`).join("")
      );
    },
  },
};

/** Positions of the little Wanderers shambling across the lawn (more each level). */
const VISITORS = [
  [156, 99, 1],
  [178, 108, 1.08],
  [137, 111, 1.12],
  [190, 95, 0.94],
  [166, 116, 1.18],
] as const;

function wanderer(x: number, y: number, s: number): string {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="9.5" rx="6" ry="1.6" fill="#1d3a16" opacity="0.25"/>
    <path d="M-2.4 3.4 -3.4 9M2 3.4 2.6 9" stroke="#4e5c7d" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="-4.4" y="-4.6" width="8.4" height="9" rx="3" fill="#7c6a47" stroke="#3c3226" stroke-width="0.8"/>
    <path d="M-3 -2.6 -9.6 -3.4M-2 0 -9 -0.4" stroke="#93ab82" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="-0.4" cy="-9.4" r="5" fill="#93ab82" stroke="#4d5a45" stroke-width="0.9"/>
    <circle cx="-2.6" cy="-9.8" r="1.5" fill="#f6dc3f"/><circle cx="0.9" cy="-10.1" r="1.2" fill="#f6dc3f"/>
    <circle cx="-2.8" cy="-9.6" r="0.6" fill="#251f2e"/><circle cx="0.7" cy="-9.9" r="0.5" fill="#251f2e"/>
    <path d="M-3.4 -13.4c1-1.6 3-2 4.4-.8" fill="none" stroke="#3a4131" stroke-width="1.2" stroke-linecap="round"/>
  </g>`;
}

/** The Diva: a big pink wig, a frilly dress and a handbag. */
function diva(x: number, y: number, s: number): string {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="9.5" rx="6.5" ry="1.6" fill="#1d3a16" opacity="0.25"/>
    <path d="M-2 4 -2.6 9M2 4 2.4 9" stroke="#93ab82" stroke-width="2" stroke-linecap="round"/>
    <path d="M-6 5.5 -3.6 -4h7.2L6 5.5z" fill="#ff7eb6" stroke="#b83f78" stroke-width="0.8" stroke-linejoin="round"/>
    <path d="M-6 5.5q1.5 1.6 3 0t3 0 3 0 3 0" fill="none" stroke="#ffffff" stroke-width="0.9"/>
    <path d="M-3.4 -2.4 -9 -1.8" stroke="#93ab82" stroke-width="1.8" stroke-linecap="round"/>
    <rect x="-11.6" y="-1.6" width="4" height="3.4" rx="0.8" fill="#9b59d0"/>
    <circle cx="0" cy="-8.6" r="4.4" fill="#93ab82" stroke="#4d5a45" stroke-width="0.8"/>
    <path d="M-5.6 -9c-1.4-6 2.6-9.4 6-8.6 4 .6 5.8 4.2 4.6 8.4-1.4-2.6-3-3.6-5-3.6s-4 1.2-5.6 3.8z" fill="#ff5fa2" stroke="#b83f78" stroke-width="0.8"/>
    <circle cx="-1.8" cy="-8.4" r="1.2" fill="#f6dc3f"/><circle cx="1.2" cy="-8.6" r="1" fill="#f6dc3f"/>
    <path d="M-1.6 -5.6q1.2.8 2.4 0" fill="none" stroke="#c2185b" stroke-width="0.9" stroke-linecap="round"/>
  </g>`;
}

/** The Acrobat: a striped leotard, a curled moustache and huge floppy shoes, mid-leap. */
function acrobat(x: number, y: number, s: number): string {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="13" rx="6" ry="1.5" fill="#1d3a16" opacity="0.2"/>
    <path d="M-2 3 -6 7M2 3 5 8" stroke="#3f63c9" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="-7.4" cy="7.6" rx="3.4" ry="1.5" fill="#ffd23f" stroke="#a8781a" stroke-width="0.6" transform="rotate(-20 -7.4 7.6)"/>
    <ellipse cx="6.6" cy="8.8" rx="3.4" ry="1.5" fill="#ffd23f" stroke="#a8781a" stroke-width="0.6" transform="rotate(25 6.6 8.8)"/>
    <rect x="-4" y="-5" width="8" height="9" rx="3.4" fill="#ffffff" stroke="#8a1f1a" stroke-width="0.8"/>
    <path d="M-4 -2.6h8M-4 0.4h8M-4 3h8" stroke="#e8483f" stroke-width="1.5"/>
    <path d="M-3 -3.6 -7.4 -8.4M3 -3.6 7.4 -8.6" stroke="#93ab82" stroke-width="1.9" stroke-linecap="round"/>
    <circle cx="0" cy="-9.4" r="4.4" fill="#93ab82" stroke="#4d5a45" stroke-width="0.8"/>
    <path d="M-1.6 -13.2c0-1.6 3.2-1.6 3.2 0z" fill="#3f63c9"/>
    <circle cx="-1.6" cy="-10" r="1.1" fill="#f6dc3f"/><circle cx="1.4" cy="-10.2" r="1" fill="#f6dc3f"/>
    <path d="M0 -7.6c-1.2-.8-3-.6-3.8.8-.4-.6-.2-1.6.4-2M0 -7.6c1.2-.8 3-.6 3.8.8.4-.6.2-1.6-.4-2" fill="none" stroke="#2b2118" stroke-width="0.9" stroke-linecap="round"/>
  </g>`;
}

/** The defenders' corner: the cottage wall, a Lantern Bloom and a Seed Blaster's sprout. */
const DEFENDERS = `
  <g>
    <path d="M-2 64h28v56H-2z" fill="#f6e3c3" stroke="#c99a6a" stroke-width="1"/>
    <path d="M-4 66 14 50 32 66z" fill="#d46c4c" stroke="#a24a32" stroke-width="1" stroke-linejoin="round"/>
    <rect x="6" y="76" width="11" height="12" rx="2" fill="#9fd6f5" stroke="#c99a6a" stroke-width="1"/>
    <path d="M11.5 76v12M6 82h11" stroke="#f6e3c3" stroke-width="1.2"/>
  </g>
  <g transform="translate(44 102)">
    <ellipse cx="0" cy="8" rx="7" ry="1.8" fill="#1d3a16" opacity="0.25"/>
    <path d="M0 8C0 2 1-4 5-8" fill="none" stroke="#4e9a35" stroke-width="2" stroke-linecap="round"/>
    <path d="M1 0c-4-1-6-4-5.6-7 3.6 0 5.6 3 5.6 7z" fill="#7fd05a" stroke="#3f8a2d" stroke-width="0.8"/>
    <path d="M5 -8c-3.2 0-5 2.8-4.4 7.2 2.6 1.6 7.4 1.4 9.4-1.6C10.4-6.6 8.4-8 5-8z" fill="#ff9a3c" stroke="#c4611a" stroke-width="1"/>
    <path d="M5.2-7.6C4 -5 4-2.4 5 -.2M8.4-6.4c.4 2 .2 4-.8 5.6" fill="none" stroke="#e0742a" stroke-width="0.7"/>
    <circle cx="5.6" cy="-3.6" r="1.6" fill="#ffe27a" opacity="0.9"/>
  </g>
  <g transform="translate(64 110)">
    <ellipse cx="0" cy="7" rx="7" ry="1.8" fill="#1d3a16" opacity="0.25"/>
    <path d="M0 7V-1" stroke="#4e9a35" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M0 3c-3.6-.2-6-2.4-6-5 3 0 5.4 1.8 6 5zM0 2c3.4-.4 5.6-2.6 5.4-5.2C2.6-3 .4-1 0 2z" fill="#7fd05a" stroke="#3f8a2d" stroke-width="0.8"/>
    <circle cx="0" cy="-5" r="5" fill="#8fdc60" stroke="#3f8a2d" stroke-width="1"/>
    <ellipse cx="4.6" cy="-5" rx="2.4" ry="2" fill="#5fae3e" stroke="#3f8a2d" stroke-width="0.8"/>
    <circle cx="-1" cy="-6.4" r="1.1" fill="#ffffff"/><circle cx="-0.8" cy="-6.2" r="0.55" fill="#24331c"/>
  </g>`;

/**
 * A little painted scene for a level's card: its time of day, rolling hills,
 * the picket fence, the striped lawn with the cottage and a couple of
 * defenders on the left, and as many zombies as the level's number (up to
 * five) shambling in from the right, a Diva or a leaping Acrobat among them
 * when the level has them.
 */
export function levelArt(level: LevelDefinition): string {
  const id = `lv-${level.id}`;
  const scene = SCENES[level.scene];
  const [top, bottom] = level.theme;
  // Lawn rows, taller towards the front (a hint of perspective), like the five lanes.
  const rows = [5, 6, 7.4, 8.6, 10];
  let lawn = "";
  let y = 84;
  rows.forEach((h, i) => {
    lawn += `<rect x="0" y="${y.toFixed(1)}" width="200" height="${(h + 0.4).toFixed(1)}" fill="${scene.lawn[i % 2]}"/>`;
    y += h;
  });
  let pickets = "";
  for (let x = 74; x < 204; x += 7) pickets += `<path d="M${x} 85v-7.6l2-2.4 2 2.4V85z"/>`;
  // The crowd: as many as the level's number (up to five), with a Diva and an Acrobat in the mix when they come.
  const has = (species: string) => level.waves.some((w) => w.enemies.some((g) => g.species === species));
  const cast: ((x: number, y: number, s: number) => string)[] = [];
  if (has("acrobat")) cast.push(acrobat);
  if (has("diva")) cast.push(diva);
  const visitors = VISITORS.slice(0, Math.max(1, Math.min(VISITORS.length, level.number)))
    .map(([x, vy, s], i) => (cast[i] ?? wanderer)(x, i === 0 && cast[0] === acrobat ? vy - 8 : vy, s))
    .join("");
  return `<svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
  </defs>
  <rect width="200" height="120" fill="url(#${id}-sky)"/>
  ${scene.sky(id)}
  <path d="M0 70C26 56 52 58 80 66s58 2 82-8 30 4 38 6V90H0z" fill="${scene.hillFar}"/>
  <path d="M0 80c30-10 60-8 92-2s70 4 108-6v20H0z" fill="${scene.hillNear}"/>
  <g fill="${scene.fence}" opacity="0.9">${pickets}<rect x="72" y="79.4" width="130" height="1.8" rx="0.9"/></g>
  ${lawn}
  <path d="M0 84h200" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1"/>
  ${DEFENDERS}
  ${visitors}
</svg>`;
}
