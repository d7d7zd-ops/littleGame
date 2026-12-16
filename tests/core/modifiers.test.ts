import { describe, expect, it } from 'vitest';
import { ARENA, DT, ROUND, RUNES, SPELLS } from '../../src/core/config';
import { Match } from '../../src/core/match';
import { METEOR, MODIFIERS, rollModifiers, type ModifierId } from '../../src/core/modifiers';
import { Rng } from '../../src/core/rng';
import type { GameEvent } from '../../src/core/events';
import { World } from '../../src/core/world';

/** Two inert mages (no AI) in a given modifier, fight already started. */
function sandbox(modifier: ModifierId): World {
  const w = new World({ seed: 21, count: 2, humanId: 0, modifier });
  for (const x of w.warlocks) {
    x.isPlayer = true;
    w.brains.delete(x.id);
  }
  w.time = w.fightStart;
  w.phase = 'fight';
  return w;
}

function place(w: World, id: number, x: number, y: number): void {
  const p = w.warlocks[id]!;
  p.pos.x = p.prevPos.x = x;
  p.pos.y = p.prevPos.y = y;
}

function run(w: World, seconds: number): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.step();
    ev.push(...w.drainEvents());
  }
  return ev;
}

describe('round modifiers', () => {
  it('rolls round 1 as classic and never repeats back-to-back', () => {
    for (let s = 1; s < 40; s++) {
      const mods = rollModifiers(5, new Rng(s));
      expect(mods[0]).toBe('none');
      for (let i = 1; i < mods.length; i++) {
        expect(mods[i]).not.toBe('none');
        expect(mods[i]).not.toBe(mods[i - 1]);
      }
    }
    const m = new Match({ seed: 5, count: 4, humanId: 0 });
    expect(m.nextModifier).toBe('none');
    expect(m.createWorld().modifier).toBe('none');
    expect(Object.keys(MODIFIERS).length).toBe(8);
  });

  it('heavy hitters boosts knockback; frenzy shortens cooldowns', () => {
    const kb = (mod: ModifierId) => {
      const w = sandbox(mod);
      w.applyHit(w.warlocks[1]!, 0, 1, 0, 0, 10);
      return w.warlocks[1]!.knockVel.x;
    };
    expect(kb('heavy')).toBeCloseTo(kb('none') * 1.2, 5);

    const w = sandbox('frenzy');
    w.warlocks[0]!.cooldowns.fireball = 0;
    w.step(new Map([[0, { moveX: 0, moveY: 0, aimX: 5, aimY: 0, cast: 'fireball' as const }]]));
    expect(w.warlocks[0]!.cooldowns.fireball).toBeCloseTo(SPELLS.fireball.cooldown * 0.6, 1);
  });

  it('ice makes knocked mages slide farther', () => {
    const slide = (mod: ModifierId) => {
      const w = sandbox(mod);
      place(w, 1, 0, 0);
      w.applyHit(w.warlocks[1]!, 0, 1, 0, 0, 8);
      run(w, 2.5);
      return w.warlocks[1]!.pos.x;
    };
    expect(slide('ice')).toBeGreaterThan(slide('none') * 1.25);
  });

  it('gale wind drifts idle mages', () => {
    const w = sandbox('gale');
    place(w, 0, 0, 0);
    expect(w.wind()).not.toBeNull();
    run(w, 3);
    expect(Math.hypot(w.warlocks[0]!.pos.x, w.warlocks[0]!.pos.y)).toBeGreaterThan(1);
    expect(sandbox('none').wind()).toBeNull();
  });

  it('meteors warn, then strike and knock mages in the blast radius', () => {
    const w = sandbox('meteors');
    place(w, 0, 0, 0);
    place(w, 1, 6, 0);
    const ev = run(w, METEOR.firstAt + 0.05);
    const warn = ev.find((e) => e.type === 'meteorWarn');
    expect(warn).toBeDefined();
    if (warn?.type !== 'meteorWarn') return;
    expect(w.meteors.length).toBe(1);
    // Stand a mage right next to the impact point.
    place(w, 1, warn.x + 1, warn.y);
    const ev2 = run(w, METEOR.warn + 0.05);
    expect(ev2.some((e) => e.type === 'meteorImpact')).toBe(true);
    expect(ev2.some((e) => e.type === 'hit' && e.cause === 'meteor' && e.targetId === 1)).toBe(true);
    expect(w.warlocks[1]!.knockVel.x).toBeGreaterThan(3);
  });

  it('earthquake collapses earlier; rune storm spawns more runes', () => {
    const w = sandbox('quake');
    place(w, 0, -1, 0);
    place(w, 1, 1, 0);
    run(w, 8.1);
    expect(w.arena.rings[3]!.state).toBe('warning');
    expect(ARENA.firstCollapseAt).toBeGreaterThan(8.1);

    const count = (mod: ModifierId) => {
      const s = sandbox(mod);
      place(s, 0, -30, 0); // keep the mages away so runes are not picked up
      place(s, 1, 30, 0);
      s.warlocks.forEach((x) => (x.hp = 1e9));
      return run(s, 20).filter((e) => e.type === 'runeSpawn').length;
    };
    expect(count('runestorm')).toBeGreaterThan(count('none'));
    expect(RUNES.maxActive).toBeGreaterThan(0);
  });

  it('every modifier produces a finished, reasonably paced bot round', () => {
    for (const mod of Object.keys(MODIFIERS) as ModifierId[]) {
      const lens: number[] = [];
      for (const seed of [1, 2, 3]) {
        const w = new World({ seed, count: 10, humanId: -1, modifier: mod });
        while (w.phase !== 'over') {
          w.step();
          w.drainEvents();
        }
        lens.push(w.fightTime);
      }
      const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
      expect(avg, mod).toBeGreaterThan(14);
      expect(avg, mod).toBeLessThanOrEqual(ROUND.duration + 0.1);
    }
  });
});
