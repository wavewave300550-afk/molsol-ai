// Preview / test page for the audio engine. Also exposes window.__audioTest for automated checks.
import { audio } from '../src/audio/audio';
import type { MusicMode, SfxName } from '../src/audio/api';
import { SFX } from '../src/audio/sfx';
import { MusicLayer, type LayerMode } from '../src/audio/music';
import { caveImpulse, Synth } from '../src/audio/synth';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const names = Object.keys(SFX) as SfxName[];
const modes: MusicMode[] = ['none', 'menu', 'build', 'combat', 'hero'];
const num = (id: string) => Number(($(id) as HTMLInputElement).value);

$('unlock').addEventListener('click', () => audio.unlock());
$('mv').addEventListener('input', () => audio.setMusicVolume(num('mv')));
$('sv').addEventListener('input', () => audio.setSfxVolume(num('sv')));
$('ambOn').addEventListener('click', () => { audio.unlock(); audio.setAmbient(true); });
$('ambOff').addEventListener('click', () => audio.setAmbient(false));
for (const m of modes) {
  const b = document.createElement('button');
  b.textContent = m;
  b.addEventListener('click', () => { audio.unlock(); audio.playMusic(m); });
  $('music').appendChild(b);
}
for (const n of names) {
  const b = document.createElement('button');
  b.textContent = n;
  b.dataset.sfx = n;
  b.addEventListener('click', () => {
    audio.unlock();
    audio.sfx(n, { pitch: num('pv'), pan: num('pn') });
  });
  $('sfx').appendChild(b);
}

interface Level { name: string; peak: number; rms: number }

function measure(buf: AudioBuffer): { peak: number; rms: number } {
  let peak = 0, sum = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = Math.abs(d[i]);
      if (v > peak) peak = v;
      sum += d[i] * d[i];
      n++;
    }
  }
  return { peak, rms: Math.sqrt(sum / n) };
}

async function offlineSfx(name: SfxName, pitch = 1): Promise<Level> {
  const sr = 22050;
  const ctx = new OfflineAudioContext(2, sr * 4.5, sr);
  const conv = ctx.createConvolver();
  conv.buffer = caveImpulse(ctx);
  const ret = ctx.createGain();
  ret.gain.value = 0.55;
  conv.connect(ret);
  ret.connect(ctx.destination);
  const dur = SFX[name](new Synth(ctx, ctx.destination, conv), 0.01, pitch);
  const buf = await ctx.startRendering();
  const m = measure(buf);
  return { name: `${name} (${dur.toFixed(2)}s)`, ...m };
}

async function offlineMusic(mode: LayerMode, seconds = 8): Promise<Level> {
  const sr = 22050;
  const ctx = new OfflineAudioContext(2, sr * seconds, sr);
  const conv = ctx.createConvolver();
  conv.buffer = caveImpulse(ctx);
  conv.connect(ctx.destination);
  const layer = new MusicLayer(ctx, mode, ctx.destination, conv, 0.01);
  layer.fade(1, 0, 0.05);
  layer.schedule(seconds - 0.5, 0);
  const buf = await ctx.startRendering();
  return { name: `music:${mode}`, ...measure(buf) };
}

async function offlineAll(): Promise<Level[]> {
  const out: Level[] = [];
  for (const n of names) out.push(await offlineSfx(n));
  for (const m of ['menu', 'build', 'combat', 'hero'] as LayerMode[]) out.push(await offlineMusic(m));
  return out;
}

async function liveAll(): Promise<void> {
  audio.unlock();
  audio.setAmbient(true);
  for (const m of ['menu', 'build', 'combat', 'hero'] as MusicMode[]) {
    audio.playMusic(m);
    await new Promise((r) => setTimeout(r, 400));
  }
  for (const n of names) {
    audio.sfx(n, { pitch: 0.8 + Math.random() * 0.4, pan: Math.random() * 2 - 1, volume: 0.8 });
    await new Promise((r) => setTimeout(r, 45));
  }
  // throttle path: hammer one sound
  for (let i = 0; i < 20; i++) audio.sfx('hitPhys');
  audio.suspend();
  await new Promise((r) => setTimeout(r, 200));
  audio.resume();
  audio.playMusic('none');
  audio.setAmbient(false);
}

(window as unknown as { __audioTest: unknown }).__audioTest = { offlineAll, offlineSfx, offlineMusic, liveAll, names };
$('log').textContent = `${names.length} sounds ready`;
