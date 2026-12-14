import type { PlayerInput, SpellId } from '../core/types';

/** Projects a canvas-relative NDC point onto the ground plane (provided by the render layer). */
export type ScreenToWorld = (ndcX: number, ndcY: number, out: { x: number; y: number }) => boolean;

/** Default key bindings (KeyboardEvent.code → spell). Mouse: LMB fireball (hold), RMB hook. */
export const KEY_BINDINGS: Record<string, SpellId> = {
  Space: 'blink',
  ShiftLeft: 'blink',
  ShiftRight: 'blink',
  KeyQ: 'homing',
  KeyE: 'charge',
  KeyR: 'wall',
  KeyF: 'hook',
};

/** Display labels for the HUD. */
export const SPELL_KEY_LABEL: Record<SpellId, string> = {
  fireball: 'LMB',
  hook: 'RMB',
  blink: 'SPACE',
  homing: 'Q',
  charge: 'E',
  wall: 'R',
};

const GAME_KEYS = new Set([
  'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', ...Object.keys(KEY_BINDINGS),
]);
const BUFFER = 0.22;
/** When several one-shots are buffered, the most defensive goes first. */
const PRIORITY: SpellId[] = ['blink', 'charge', 'wall', 'hook', 'homing', 'fireball'];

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
      const s = KEY_BINDINGS[e.code];
      if (s) this.buffered.set(s, BUFFER);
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
      if (e.button === 2) this.buffered.set('hook', BUFFER);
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
    for (const [s, t] of this.buffered) {
      const nt = t - dt;
      if (nt <= 0) this.buffered.delete(s);
      else this.buffered.set(s, nt);
    }
    if (!this.enabled) {
      this.buffered.clear();
      return out;
    }
    for (const s of PRIORITY) {
      const wants = this.buffered.has(s) || (s === 'fireball' && this.lmb);
      if (wants && ready(s)) {
        out.cast = s;
        this.buffered.delete(s);
        break;
      }
    }
    return out;
  }
}
