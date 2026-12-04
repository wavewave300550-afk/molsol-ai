/**
 * Sigilfall: Otherworld Saga — entry point.
 */
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/cinzel/latin-900.css';
import '@fontsource/bangers/latin-400.css';
import './ui/styles.css';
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
  let stage: Stage;
  try {
    stage = new Stage(glHost);
  } catch (e) {
    if (loading) loading.innerHTML = '<p>WebGL is required to play Sigilfall.<br>Please enable hardware acceleration.</p>';
    throw e;
  }
  const game = new Game();
  const portraits = new Portraits(stage);
  const menu = new MenuView();
  menu.setMode({ kind: 'title' }, true);
  stage.setView(menu);
  // pre-render hero portraits while the title is shown
  const warm = HEROES.map((h) => portraits.get(h, 'face'));
  await Promise.race([Promise.all(warm), new Promise((r) => setTimeout(r, 4000))]);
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
