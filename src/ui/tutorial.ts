import type { GameEvent } from '../core/events';
import type { World } from '../core/world';
import { button, el } from './dom';

interface Tip {
  id: string;
  html: string;
  /** Minimum seconds on screen. */
  min: number;
  /** Auto-dismiss after this many seconds. */
  max: number;
}

const TIPS: Record<string, Tip> = {
  move: { id: 'move', html: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move', min: 1.5, max: 8 },
  fire: { id: 'fire', html: 'Aim with the mouse · <kbd>LEFT CLICK</kbd> to throw a Fireball', min: 1.5, max: 12 },
  knock: { id: 'knock', html: 'Hurt mages fly farther — <b>knock them into the lava!</b>', min: 3.5, max: 4.5 },
  blink: { id: 'blink', html: 'In the lava! Press <kbd>SPACE</kbd> to Blink back to safety', min: 1.5, max: 4 },
  ring: { id: 'ring', html: 'The outer ring is crumbling — <b>move to the center!</b>', min: 3, max: 4 },
  rune: { id: 'rune', html: 'Grab glowing <b>runes</b> for power-ups', min: 3, max: 4 },
};

/**
 * First-match coach: short contextual hints. The core loop (move → fire → knock out) runs in
 * order; lava, ring and rune tips interrupt once each when they first become relevant.
 */
export class TutorialCoach {
  readonly root: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private active = false;
  private queue: string[] = [];
  private shown = new Set<string>();
  private current: Tip | null = null;
  private t = 0;
  private moved = 0;
  private fireballs = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(parent: HTMLElement, private readonly onSkip: () => void) {
    this.root = el('div', 'coach hidden');
    this.text = el('div', 'coach-text');
    this.root.append(this.text, button('coach-skip', 'Skip tips', () => this.skip()));
    parent.appendChild(this.root);
  }

  get isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.active = true;
    this.queue = ['move', 'fire', 'knock'];
    this.shown.clear();
    this.current = null;
    this.moved = 0;
    this.fireballs = 0;
  }

  stop(): void {
    this.active = false;
    this.current = null;
    this.root.classList.add('hidden');
  }

  private skip(): void {
    this.stop();
    this.onSkip();
  }

  /** Call on every new round of the coached match. */
  roundStart(world: World): void {
    const me = world.warlocks[world.humanId];
    if (me) {
      this.lastX = me.pos.x;
      this.lastY = me.pos.y;
    }
  }

  private interrupt(id: string): void {
    if (this.shown.has(id) || !this.active) return;
    this.queue = this.queue.filter((q) => q !== id);
    this.queue.unshift(id);
    // Interrupts preempt the current tip once it has been visible for its minimum time.
    if (this.current && this.t >= this.current.min) this.current = null;
  }

  onEvents(events: readonly GameEvent[], world: World): void {
    if (!this.active) return;
    for (const e of events) {
      if (e.type === 'cast' && e.id === world.humanId && e.spell === 'fireball') this.fireballs++;
      if (e.type === 'lavaEnter' && e.id === world.humanId) this.interrupt('blink');
      if (e.type === 'ringWarn') this.interrupt('ring');
      if (e.type === 'runeSpawn') this.interrupt('rune');
      if (e.type === 'blink' && e.id === world.humanId && this.current?.id === 'blink') this.t = Math.max(this.t, 99);
    }
  }

  update(world: World, dt: number): void {
    if (!this.active) return;
    const me = world.warlocks[world.humanId];
    if (!me || !me.alive || world.phase !== 'fight') {
      this.root.classList.add('hidden');
      return;
    }
    this.moved += Math.hypot(me.pos.x - this.lastX, me.pos.y - this.lastY);
    this.lastX = me.pos.x;
    this.lastY = me.pos.y;

    if (this.current) {
      this.t += dt;
      const c = this.current;
      const satisfied =
        (c.id === 'move' && this.moved > 4) || (c.id === 'fire' && this.fireballs >= 2) || this.t >= 99;
      if ((satisfied && this.t >= c.min) || this.t >= c.max) {
        this.shown.add(c.id);
        this.current = null;
      }
    }
    if (!this.current) {
      const next = this.queue.shift();
      if (next) {
        this.current = TIPS[next]!;
        this.t = 0;
        this.text.innerHTML = this.current.html;
        // Restart the pop-in animation.
        this.root.classList.remove('pop');
        void this.root.offsetWidth;
        this.root.classList.add('pop');
      }
    }
    this.root.classList.toggle('hidden', !this.current);
  }
}
