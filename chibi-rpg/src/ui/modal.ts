import { h, pressable, sfx } from './dom';
import { icon } from './icons';

export interface ModalHandle {
  el: HTMLElement;
  close(): void;
}

/** Pastel modal with a ribbon title and a close button. */
export function openModal(
  host: HTMLElement,
  opts: { title: string; ribbon?: 'pink' | 'blue' | 'purple' | 'mint' | 'gold'; body: HTMLElement; closable?: boolean; className?: string; onClose?: () => void },
): ModalHandle {
  const layer = h('div', { class: 'modal-layer' });
  const panel = h('div', { class: `panel modal ${opts.className ?? ''}` });
  const ribbon = h('div', { class: `ribbon ${opts.ribbon && opts.ribbon !== 'pink' ? opts.ribbon : ''}`, text: opts.title });
  panel.append(ribbon, opts.body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    layer.classList.add('out');
    setTimeout(() => layer.remove(), 180);
    opts.onClose?.();
  };
  if (opts.closable !== false) {
    const x = pressable(h('button', { class: 'icon-btn close', html: icon('close'), attrs: { 'aria-label': 'Close' } }), close, 'back');
    panel.append(x);
    layer.addEventListener('click', (e) => {
      if (e.target === layer) {
        sfx('back');
        close();
      }
    });
  }
  layer.append(panel);
  host.append(layer);
  return { el: panel, close };
}
