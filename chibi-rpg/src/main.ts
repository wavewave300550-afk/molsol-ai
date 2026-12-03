// Only the Latin (Fredoka, Mali) and Thai (Mali) subsets are bundled.
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/mali/latin-500.css';
import '@fontsource/mali/latin-600.css';
import '@fontsource/mali/latin-700.css';
import '@fontsource/mali/thai-500.css';
import '@fontsource/mali/thai-600.css';
import '@fontsource/mali/thai-700.css';
import './ui/styles/main.css';
import './ui/styles/battle.css';
import { GAME_TITLE } from './config/game';
import { Game } from './game/Game';

/** Scales the whole UI from a 390 px-wide phone design. */
function fitRootFont(app: HTMLElement): void {
  const apply = () => {
    const w = app.clientWidth || 390;
    const size = Math.max(12, Math.min(22, (w / 390) * 16));
    document.documentElement.style.fontSize = `${size}px`;
  };
  apply();
  new ResizeObserver(apply).observe(app);
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;
  fitRootFont(app);
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

  const loading = document.getElementById('loading')!;
  const bar = loading.querySelector('.bar i') as HTMLElement;
  loading.querySelector('.logo')!.innerHTML = `${GAME_TITLE.replace(' ', '<br>')}<small>3D Chibi Fantasy RPG</small>`;

  try {
    const game = new Game(app);
    await game.boot((k) => (bar.style.width = `${Math.round(k * 100)}%`));
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 600);
  } catch (err) {
    console.error(err);
    loading.querySelector('.logo')!.innerHTML = `ขออภัย เปิดเกมไม่ได้<small>อุปกรณ์นี้อาจไม่รองรับ WebGL</small>`;
  }
}

void main();
