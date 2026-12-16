import { ARENA } from './config';
import type { Ring } from './types';

export class Arena {
  readonly rings: Ring[];
  /** Fight-time (seconds since fight start) of the next warning; Infinity when done. */
  private nextWarnAt: number;

  private readonly interval: number;

  constructor(firstCollapseAt: number = ARENA.firstCollapseAt, collapseInterval: number = ARENA.collapseInterval) {
    this.interval = collapseInterval;
    const radii = ARENA.ringRadii;
    this.rings = radii.map((outer, i) => ({
      index: i,
      inner: i === 0 ? 0 : radii[i - 1]!,
      outer,
      state: 'solid' as const,
      stateTime: 0,
    }));
    this.nextWarnAt = firstCollapseAt;
  }

  /** Radius of solid ground (includes rings that are only warning). */
  get groundRadius(): number {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      if (this.rings[i]!.state !== 'collapsed') return this.rings[i]!.outer;
    }
    return 0;
  }

  /** Radius considered safe for AI: excludes warning rings. */
  get safeRadius(): number {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      if (this.rings[i]!.state === 'solid') return this.rings[i]!.outer;
    }
    return this.rings[0]!.outer;
  }

  isOnGround(x: number, y: number): boolean {
    return x * x + y * y <= this.groundRadius * this.groundRadius;
  }

  /**
   * Advance collapse schedule.
   * @param fightTime seconds since the fight began
   * @param worldTime absolute world time for state stamps
   * @returns events to emit as [kind, ringIndex]
   */
  update(fightTime: number, worldTime: number): Array<['warn' | 'collapse', number]> {
    const out: Array<['warn' | 'collapse', number]> = [];
    for (const r of this.rings) {
      if (r.state === 'warning' && worldTime - r.stateTime >= ARENA.warnDuration) {
        r.state = 'collapsed';
        r.stateTime = worldTime;
        out.push(['collapse', r.index]);
      }
    }
    if (fightTime >= this.nextWarnAt) {
      // Outermost solid ring (never ring 0) starts warning.
      for (let i = this.rings.length - 1; i >= 1; i--) {
        const r = this.rings[i]!;
        if (r.state === 'solid') {
          r.state = 'warning';
          r.stateTime = worldTime;
          out.push(['warn', i]);
          break;
        }
      }
      this.nextWarnAt += this.interval;
    }
    return out;
  }
}
