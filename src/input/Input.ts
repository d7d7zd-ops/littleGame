import type { PlayerInput, SpellId } from '../core/types';

/** Projects a canvas-relative NDC point onto the ground plane (provided by the render layer). */
export type ScreenToWorld = (ndcX: number, ndcY: number, out: { x: number; y: number }) => boolean;

const GAME_KEYS = new Set([
  'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE',
]);
const BUFFER = 0.22;

/** Keyboard + mouse → core PlayerInput. Pure numbers out; no engine types. */
export class Input {
  private readonly keys = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private lmb = false;
  /** Buffered one-shot casts (spell → seconds remaining). */
  private readonly buffered = new Map<SpellId, number>();
  private readonly aim = { x: 0, y: 0 };
  enabled = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') this.buffered.set('blink', BUFFER);
      if (e.code === 'KeyQ') this.buffered.set('fireball', BUFFER);
    });
    window.addEventListener('keyup', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.lmb = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointermove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (e.button === 0) {
        this.lmb = true;
        this.buffered.set('fireball', BUFFER);
      }
      if (e.button === 2) this.buffered.set('blink', BUFFER);
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.lmb = false;
    });
  }

  /** Called once per sim step. `ready(spell)` tells whether the spell can fire this tick. */
  sample(toWorld: ScreenToWorld, dt: number, ready: (s: SpellId) => boolean, out: PlayerInput): PlayerInput {
    const k = this.keys;
    let mx = 0;
    let my = 0;
    if (this.enabled) {
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    }
    const l = Math.hypot(mx, my);
    out.moveX = l > 0 ? mx / l : 0;
    out.moveY = l > 0 ? my / l : 0;

    const r = this.canvas.getBoundingClientRect();
    const ndcX = ((this.mouseX - r.left) / Math.max(1, r.width)) * 2 - 1;
    const ndcY = -(((this.mouseY - r.top) / Math.max(1, r.height)) * 2 - 1);
    if (toWorld(ndcX, ndcY, this.aim)) {
      out.aimX = this.aim.x;
      out.aimY = this.aim.y;
    }

    out.cast = null;
    if (this.enabled) {
      // Blink has priority (escape), then buffered/held fireball.
      for (const [s, t] of this.buffered) {
        const nt = t - dt;
        if (nt <= 0) this.buffered.delete(s);
        else this.buffered.set(s, nt);
      }
      if (this.buffered.has('blink') && ready('blink')) {
        out.cast = 'blink';
        this.buffered.delete('blink');
      } else if ((this.lmb || this.buffered.has('fireball')) && ready('fireball')) {
        out.cast = 'fireball';
        this.buffered.delete('fireball');
      }
    }
    return out;
  }
}
