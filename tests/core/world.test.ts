import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARENA, DT, ROUND, WARLOCK } from '../../src/core/config';
import { World } from '../../src/core/world';

function runFight(w: World, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n && w.phase !== 'over'; i++) w.step();
}

/** A world with only two inert warlocks (no AI interference). */
function duel(): World {
  const w = new World({ seed: 7, count: 2, humanId: 0 });
  // Make warlock 1 human-like too by removing its brain: it then receives empty input.
  w.warlocks[1]!.isPlayer = true;
  w.brains.delete(1);
  for (const x of w.warlocks) x.cooldowns.fireball = 0;
  w.time = w.fightStart; // skip countdown
  return w;
}

describe('core simulation', () => {
  it('fireball hit applies knockback that scales with damage taken', () => {
    const w = duel();
    const [a, b] = w.warlocks;
    a!.pos.x = 0; a!.pos.y = 0;
    b!.pos.x = 4; b!.pos.y = 0;
    w.applyHit(b!, a!.id, 1, 0, 10, 10);
    const first = Math.hypot(b!.knockVel.x, b!.knockVel.y);
    b!.knockVel.x = 0; b!.knockVel.y = 0;
    w.applyHit(b!, a!.id, 1, 0, 10, 10);
    const second = Math.hypot(b!.knockVel.x, b!.knockVel.y);
    expect(first).toBeGreaterThan(10);
    expect(second).toBeGreaterThan(first);
    expect(b!.tumble).toBeGreaterThan(0);
    expect(b!.lastHitBy).toBe(a!.id);
  });

  it('a cast fireball travels and knocks the target away', () => {
    const w = duel();
    const [a, b] = w.warlocks;
    a!.pos.x = -3; a!.pos.y = 0;
    b!.pos.x = 3; b!.pos.y = 0;
    const inputs = new Map([[0, { moveX: 0, moveY: 0, aimX: 3, aimY: 0, cast: 'fireball' as const }]]);
    w.step(inputs);
    expect(w.projectiles.length).toBe(1);
    for (let i = 0; i < 30; i++) w.step();
    expect(b!.hp).toBeLessThan(WARLOCK.maxHp);
    expect(b!.pos.x).toBeGreaterThan(3.5);
    const events = w.drainEvents().map((e) => e.type);
    expect(events).toContain('cast');
    expect(events).toContain('hit');
  });

  it('warlocks off the island burn in lava and die', () => {
    const w = duel();
    const b = w.warlocks[1]!;
    b.pos.x = ARENA.ringRadii[3] + 3;
    b.pos.y = 0;
    runFight(w, 6);
    expect(b.alive).toBe(false);
    expect(b.deathCause).toBe('lava');
    expect(w.phase).toBe('over');
    expect(w.winnerId).toBe(0);
  });

  it('rings warn then collapse, shrinking the ground', () => {
    const w = duel();
    // Keep both warlocks safe in the centre.
    w.warlocks[0]!.pos.x = -1; w.warlocks[0]!.pos.y = 0;
    w.warlocks[1]!.pos.x = 1; w.warlocks[1]!.pos.y = 0;
    expect(w.arena.groundRadius).toBe(ARENA.ringRadii[3]);
    runFight(w, ARENA.firstCollapseAt + 0.1);
    expect(w.arena.rings[3]!.state).toBe('warning');
    expect(w.arena.groundRadius).toBe(ARENA.ringRadii[3]);
    runFight(w, ARENA.warnDuration);
    expect(w.arena.rings[3]!.state).toBe('collapsed');
    expect(w.arena.groundRadius).toBe(ARENA.ringRadii[2]);
    expect(w.arena.isOnGround(ARENA.ringRadii[2] + 1, 0)).toBe(false);
    runFight(w, ROUND.duration);
    expect(w.arena.rings[0]!.state).toBe('solid');
  });

  it('is deterministic for a given seed', () => {
    const sim = (seed: number) => {
      const w = new World({ seed, count: 10, humanId: -1 });
      runFight(w, ROUND.countdown + ROUND.duration + 1);
      return JSON.stringify(w.warlocks.map((x) => [x.pos.x.toFixed(5), x.pos.y.toFixed(5), x.hp.toFixed(4), x.placement]));
    };
    expect(sim(1234)).toBe(sim(1234));
    expect(sim(1234)).not.toBe(sim(99));
  });

  it('an all-bot match produces knockouts and a finished round', () => {
    let totalDeaths = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = new World({ seed, count: 10, humanId: -1 });
      runFight(w, ROUND.countdown + ROUND.duration + 1);
      expect(w.phase).toBe('over');
      totalDeaths += w.warlocks.filter((x) => !x.alive).length;
    }
    // On average bots should knock each other into lava a lot.
    expect(totalDeaths / 4).toBeGreaterThan(4);
  });

  it('src/core never imports three or outer layers', () => {
    const root = join(process.cwd(), 'src/core');
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    for (const f of walk(root).filter((p) => p.endsWith('.ts'))) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/from ['"]three/);
      expect(src, f).not.toMatch(/from ['"][./]*\/(render|ui|input|platform|game)\//);
    }
  });
});
