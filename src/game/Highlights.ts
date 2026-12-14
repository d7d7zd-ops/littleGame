import type { GameEvent } from '../core/events';
import type { World } from '../core/world';

export interface Highlight {
  title: string;
  /** Focus point (world XZ). */
  x: number;
  y: number;
  /** Real-time seconds of slow motion. */
  duration: number;
  /** Time scale while active. */
  scale: number;
}

interface Launch {
  src: number;
  id: number;
  t: number;
  x: number;
  y: number;
}

const MULTI_WINDOW = 0.6;
const COOLDOWN = 4;
const MULTI_TITLES = ['', '', 'DOUBLE KNOCKOUT!', 'TRIPLE KNOCKOUT!', 'MEGA KNOCKOUT!'];

/**
 * Watches simulation events for replay-worthy moments (one blast sending several warlocks
 * flying off the island, big player ring-outs, the final knockout) and requests slow motion.
 * Pure logic: no rendering, no DOM.
 */
export class HighlightDirector {
  private recent: Launch[] = [];
  private cooldownUntil = -1;

  reset(): void {
    this.recent = [];
    this.cooldownUntil = -1;
  }

  consume(events: readonly GameEvent[], world: World): Highlight | null {
    let best: Highlight | null = null;
    const now = world.time;
    this.recent = this.recent.filter((r) => now - r.t < MULTI_WINDOW);
    for (const e of events) {
      if (e.type === 'launch' && e.ringOut && e.sourceId >= 0 && e.sourceId !== e.id) {
        this.recent.push({ src: e.sourceId, id: e.id, t: e.t, x: e.x, y: e.y });
        const group = this.recent.filter((r) => r.src === e.sourceId);
        const ids = new Set(group.map((r) => r.id));
        if (ids.size >= 2 && now >= this.cooldownUntil) {
          const n = Math.min(4, ids.size);
          const x = group.reduce((a, r) => a + r.x, 0) / group.length;
          const y = group.reduce((a, r) => a + r.y, 0) / group.length;
          best = { title: MULTI_TITLES[n]!, x, y, duration: 0.9 + n * 0.2, scale: 0.2 };
        } else if (
          !best &&
          e.sourceId === world.humanId &&
          e.impulse >= 20 &&
          now >= this.cooldownUntil
        ) {
          best = { title: 'RING OUT!', x: e.x, y: e.y, duration: 0.7, scale: 0.28 };
        }
      }
      if (e.type === 'death' && world.phase !== 'countdown') {
        const alive = world.warlocks.filter((w) => w.alive).length;
        if (alive === 1) {
          best = { title: 'FINAL KNOCKOUT!', x: e.x, y: e.y, duration: 1.4, scale: 0.18 };
        }
      }
    }
    if (best) this.cooldownUntil = now + COOLDOWN;
    return best;
  }
}
