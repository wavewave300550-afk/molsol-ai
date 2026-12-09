// Dev harness: the game without the DOM UI (for renderer testing).
import { App } from '../src/app/app';
const app = new App(document.getElementById('gl') as HTMLCanvasElement, document.getElementById('overlay') as HTMLCanvasElement);
const resize = () => { app.engine.resize(innerWidth, innerHeight); app.overlay.resize(innerWidth, innerHeight); };
resize();
addEventListener('resize', resize);
(window as unknown as { __app: App }).__app = app;
document.getElementById('boot')?.remove();
