import type { Settings } from '../game/settings';
import { button, el } from './dom';

/** Music / SFX volume and graphics quality. */
export class SettingsScreen {
  readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly onChange: (s: Settings) => void, onClose: () => void) {
    this.root = el('div', 'screen settings hidden');
    const panel = el('div', 'panel modal-panel settings-panel');
    const head = el('div', 'modal-head');
    head.append(el('div', 'modal-title', 'SETTINGS'), button('btn btn-close', '✕', onClose));
    this.body = el('div', 'settings-body');
    panel.append(head, this.body);
    this.root.appendChild(panel);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) onClose();
    });
    parent.appendChild(this.root);
  }

  open(s: Settings): void {
    const cur = { ...s };
    this.body.replaceChildren();
    const slider = (label: string, key: 'music' | 'sfx') => {
      const row = el('label', 'set-row');
      const input = el('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(cur[key] * 100));
      const val = el('span', 'set-val', `${input.value}%`);
      input.addEventListener('input', () => {
        cur[key] = Number(input.value) / 100;
        val.textContent = `${input.value}%`;
        this.onChange({ ...cur });
      });
      row.append(el('span', 'set-label', label), input, val);
      return row;
    };
    const q = el('div', 'set-row');
    q.append(el('span', 'set-label', 'Graphics'));
    const seg = el('div', 'seg');
    for (const opt of ['auto', 'high', 'medium', 'low'] as const) {
      const b = button('seg-btn' + (cur.quality === opt ? ' on' : ''), opt.toUpperCase(), () => {
        cur.quality = opt;
        for (const x of seg.children) x.classList.toggle('on', x === b);
        this.onChange({ ...cur });
      });
      seg.appendChild(b);
    }
    q.appendChild(seg);
    this.body.append(slider('Music', 'music'), slider('Sound effects', 'sfx'), q);
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }
}
