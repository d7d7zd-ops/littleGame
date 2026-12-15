import { button, el } from './dom';

/** Esc pause overlay. */
export class PauseScreen {
  readonly root: HTMLDivElement;
  constructor(parent: HTMLElement, onResume: () => void, onQuit: () => void, onSettings: () => void) {
    this.root = el('div', 'screen pause hidden');
    const panel = el('div', 'panel pause-panel');
    panel.append(
      el('div', 'pause-title', 'PAUSED'),
      button('btn btn-primary', 'RESUME', onResume),
      button('btn btn-secondary', 'SETTINGS', onSettings),
      button('btn btn-secondary', 'QUIT TO MENU', onQuit),
      el('div', 'pause-hint', 'Press ESC to resume'),
    );
    this.root.appendChild(panel);
    parent.appendChild(this.root);
  }
  open(): void {
    this.root.classList.remove('hidden');
  }
  close(): void {
    this.root.classList.add('hidden');
  }
}
