import './style.css';
import { registerContent } from './content';
import { Game } from './core/Game';

registerContent();

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

function fail(message: string): void {
  const overlay = document.getElementById('overlay');
  if (!overlay) return;
  overlay.innerHTML = `<div class="screen dim show"><div class="card"><h2>Tomebound</h2><p>${message}</p></div></div>`;
}

try {
  const game = new Game(canvas);
  void game.start();
  // handy for debugging from the console
  (window as unknown as { game: Game }).game = game;
} catch (err) {
  console.error(err);
  fail('This browser could not start WebGL. Try a recent version of Chrome, Edge, Firefox or Safari.');
}
