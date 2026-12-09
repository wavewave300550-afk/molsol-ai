// Dungeon Overlord — entry point.
import { App } from './app/app';
import { UI } from './ui/ui';
import './ui/style.css';

function boot(): void {
  const gl = document.getElementById('gl') as HTMLCanvasElement;
  const overlay = document.getElementById('overlay') as HTMLCanvasElement;
  const root = document.getElementById('ui') as HTMLElement;
  let app: App;
  try {
    app = new App(gl, overlay);
  } catch (err) {
    const b = document.getElementById('boot');
    if (b) b.lastElementChild!.textContent = 'อุปกรณ์นี้ไม่รองรับ WebGL — ' + String((err as Error)?.message ?? err);
    throw err;
  }
  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    app.engine.resize(w, h);
    app.overlay.resize(w, h);
  };
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 250));
  window.visualViewport?.addEventListener('resize', resize);

  const ui = new UI(root, app);
  app.attachUI(ui);
  (window as unknown as { __app: App }).__app = app;

  const b = document.getElementById('boot');
  if (b) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      b.style.opacity = '0';
      setTimeout(() => b.remove(), 600);
    }));
  }
}

boot();
