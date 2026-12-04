/**
 * Sigilfall: Otherworld Saga — entry point.
 */
import './ui/styles.css'; // also declares the bundled web fonts (Nunito, Cinzel, Bangers)
import { audio } from './audio/audio';
import { getStage } from './data/campaign';
import { HEROES } from './data/heroes';
import { Game } from './game/state';
import { Portraits } from './render/portraits';
import { Stage } from './render/stage';
import { MenuView } from './scenes/menuView';
import { App } from './ui/app';

async function boot(): Promise<void> {
  const glHost = document.getElementById('gl')!;
  const ui = document.getElementById('ui')!;
  const loading = document.getElementById('loading');
  const bar = loading?.querySelector<HTMLElement>('.pbar i');
  const progress = (k: number) => { if (bar) bar.style.width = `${Math.round(k * 100)}%`; };
  progress(0.15);
  let stage: Stage;
  try {
    stage = new Stage(glHost);
  } catch (e) {
    if (loading) loading.innerHTML = '<div class="ld"><p>WEBGL REQUIRED</p><small>Please enable hardware acceleration to play Sigilfall.</small></div>';
    throw e;
  }
  const game = new Game();
  const portraits = new Portraits(stage);
  const menu = new MenuView();
  menu.setMode({ kind: 'title' }, true);
  stage.setView(menu);
  // pre-render hero portraits while the title is shown
  progress(0.35);
  let done = 0;
  const warm = HEROES.map((h) => portraits.get(h, 'face').then(() => progress(0.35 + (0.6 * ++done) / HEROES.length)));
  await Promise.race([Promise.all(warm), new Promise((r) => setTimeout(r, 4000))]);
  // make sure the UI fonts are ready so the first screen doesn't reflow
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1200))]);
  progress(1);
  const app = new App(game, stage, portraits, menu, ui);
  (window as unknown as { sigilfall: unknown }).sigilfall = { game, stage, app, menu, portraits };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') game.touch();
  });
  window.addEventListener('pointerup', () => audio.unlock(), { passive: true });
  if (loading) {
    loading.style.opacity = '0';
    setTimeout(() => loading.remove(), 500);
  }
  const params = new URLSearchParams(location.search);
  if (params.has('skiptitle') || params.has('battle')) {
    (app as unknown as { enterMenus(): void }).enterMenus();
    const b = params.get('battle');
    if (b) void app.startBattle(b.startsWith('t') ? { kind: 'tower', floor: Number(b.slice(1)) || 1 } : { kind: 'stage', stage: getStage(b) }, true);
  } else app.showTitle();
}

void boot();
