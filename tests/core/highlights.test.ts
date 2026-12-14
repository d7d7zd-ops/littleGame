import { describe, expect, it } from 'vitest';
import { DT, ROUND } from '../../src/core/config';
import { World } from '../../src/core/world';
import { HighlightDirector } from '../../src/game/Highlights';

describe('highlight director', () => {
  it('fires slow-mo moments in bot matches, respecting its cooldown', () => {
    let total = 0;
    let finals = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = new World({ seed, count: 10, humanId: -1 });
      const d = new HighlightDirector();
      let lastT = -99;
      for (let i = 0; i < Math.round((ROUND.countdown + ROUND.duration + 1) / DT) && w.phase !== 'over'; i++) {
        w.step();
        const h = d.consume(w.drainEvents(), w);
        if (h) {
          total++;
          if (h.title === 'FINAL KNOCKOUT!') finals++;
          else expect(w.time - lastT).toBeGreaterThanOrEqual(4 - 1e-6);
          lastT = w.time;
          expect(h.scale).toBeLessThan(0.5);
          expect(h.duration).toBeGreaterThan(0.5);
        }
      }
    }
    expect(total).toBeGreaterThan(6);
    expect(finals).toBeGreaterThan(3);
  });

  it('detects one source ringing out two warlocks at once', () => {
    const w = new World({ seed: 3, count: 4, humanId: -1 });
    w.time = w.fightStart + 1;
    w.phase = 'fight';
    const d = new HighlightDirector();
    const mk = (id: number) => ({ type: 'launch' as const, t: w.time, id, sourceId: 0, ringOut: true, impulse: 18, x: 20, y: 0, dirX: 1, dirY: 0 });
    expect(d.consume([mk(1)], w)).toBeNull();
    const h = d.consume([mk(2)], w);
    expect(h?.title).toBe('DOUBLE KNOCKOUT!');
  });
});
