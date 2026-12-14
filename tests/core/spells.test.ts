import { describe, expect, it } from 'vitest';
import { ARENA, DT, ROUND, RUNES, SPELLS, WARLOCK } from '../../src/core/config';
import type { GameEvent } from '../../src/core/events';
import type { PlayerInput, SpellId } from '../../src/core/types';
import { World } from '../../src/core/world';

/** Two-or-more inert warlocks with every spell ready; no AI. */
function sandbox(count = 2): World {
  const w = new World({ seed: 11, count, humanId: 0 });
  for (const x of w.warlocks) {
    x.isPlayer = true;
    x.loadout = ['fireball', 'hook', 'blink', 'homing', 'charge', 'wall'];
    for (const k of Object.keys(x.cooldowns) as SpellId[]) x.cooldowns[k] = 0;
    w.brains.delete(x.id);
  }
  w.time = w.fightStart;
  return w;
}

const cast = (id: number, spell: SpellId, aimX: number, aimY: number): Map<number, PlayerInput> =>
  new Map([[id, { moveX: 0, moveY: 0, aimX, aimY, cast: spell }]]);

function run(w: World, seconds: number, events: GameEvent[] = []): GameEvent[] {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.step();
    events.push(...w.drainEvents());
  }
  return events;
}

function place(w: World, id: number, x: number, y: number): void {
  const p = w.warlocks[id]!;
  p.pos.x = p.prevPos.x = x;
  p.pos.y = p.prevPos.y = y;
}

describe('phase 2 spells', () => {
  it('hook yanks the target toward the caster', () => {
    const w = sandbox();
    place(w, 0, -5, 0);
    place(w, 1, 5, 0);
    w.step(cast(0, 'hook', 5, 0));
    const ev = run(w, 0.6);
    const b = w.warlocks[1]!;
    expect(ev.some((e) => e.type === 'hit' && e.cause === 'hook')).toBe(true);
    expect(b.pos.x).toBeLessThan(4);
  });

  it('shield charge dashes, knocks the first warlock away and blocks projectiles', () => {
    const w = sandbox(3);
    place(w, 0, -4, 0);
    place(w, 1, 0, 0);
    place(w, 2, 0, 8);
    w.step(cast(0, 'charge', 0, 0));
    expect(w.warlocks[0]!.chargeTime).toBeGreaterThan(0);
    const ev = run(w, 0.4);
    expect(ev.some((e) => e.type === 'hit' && e.cause === 'charge' && e.targetId === 1)).toBe(true);
    expect(w.warlocks[1]!.knockVel.x).toBeGreaterThan(5);
    expect(w.warlocks[0]!.chargeTime).toBe(0);

    // Blocking: a fireball into a charging warlock is absorbed.
    const w2 = sandbox();
    place(w2, 0, 0, 0);
    place(w2, 1, 12, 0);
    w2.warlocks[0]!.chargeTime = 1;
    w2.warlocks[0]!.chargeDirX = 1;
    w2.warlocks[0]!.chargeDirY = 0;
    w2.step(cast(1, 'fireball', 0, 0));
    const ev2 = run(w2, 0.3);
    expect(ev2.some((e) => e.type === 'projectileEnd' && e.reason === 'blocked')).toBe(true);
    expect(w2.warlocks[0]!.hp).toBe(WARLOCK.maxHp);
  });

  it('reflect wall bounces enemy projectiles back and transfers ownership', () => {
    const w = sandbox();
    place(w, 0, 0, 0);
    place(w, 1, 12, 0);
    w.step(cast(0, 'wall', 5, 0));
    expect(w.walls.length).toBe(1);
    w.step(cast(1, 'fireball', 0, 0));
    const ev = run(w, 1.6);
    expect(ev.some((e) => e.type === 'reflect')).toBe(true);
    // The reflected shot hits its original caster.
    expect(ev.some((e) => e.type === 'hit' && e.targetId === 1 && e.sourceId === 0)).toBe(true);
    expect(w.warlocks[0]!.hp).toBe(WARLOCK.maxHp);
    run(w, SPELLS.wall.duration);
    expect(w.walls.length).toBe(0);
  });

  it('homing missile curves onto a target off the initial line', () => {
    const w = sandbox();
    place(w, 0, 0, 0);
    place(w, 1, 8, 6);
    // Aim straight along +x; the missile must steer toward (8, 6).
    w.step(cast(0, 'homing', 8, 6));
    w.projectiles[0]!.vel.x = SPELLS.homing.speed;
    w.projectiles[0]!.vel.y = 0;
    const ev = run(w, 2.5);
    expect(ev.some((e) => e.type === 'hit' && e.cause === 'homing' && e.targetId === 1)).toBe(true);
  });

  it('runes spawn during the fight and buff whoever touches them', () => {
    const w = sandbox();
    place(w, 0, 0, 0);
    place(w, 1, 3, 3);
    const ev = run(w, RUNES.firstAt + 0.1);
    const spawn = ev.find((e) => e.type === 'runeSpawn');
    expect(spawn).toBeDefined();
    const rune = w.runes[0]!;
    place(w, 0, rune.x, rune.y);
    w.warlocks[0]!.hp = 50;
    const ev2 = run(w, 0.05);
    const pick = ev2.find((e) => e.type === 'runePickup');
    expect(pick).toBeDefined();
    const me = w.warlocks[0]!;
    const buffed = me.buffs.haste > 0 || me.buffs.power > 0 || me.buffs.ward > 0 || me.hp > 50;
    expect(buffed).toBe(true);
    expect(me.runesTaken).toBe(1);
  });

  it('ward halves incoming knockback, power boosts outgoing', () => {
    const w = sandbox();
    const [a, b] = w.warlocks;
    w.applyHit(b!, a!.id, 1, 0, 0, 10);
    const base = b!.knockVel.x;
    b!.knockVel.x = 0;
    b!.buffs.ward = 5;
    w.applyHit(b!, a!.id, 1, 0, 0, 10);
    expect(b!.knockVel.x).toBeCloseTo(base * RUNES.ward.knockbackMul, 5);
    b!.knockVel.x = 0;
    b!.buffs.ward = 0;
    a!.buffs.power = 5;
    w.applyHit(b!, a!.id, 1, 0, 0, 10);
    expect(b!.knockVel.x).toBeCloseTo(base * RUNES.power.knockbackMul, 5);
  });

  it('emits a ringOut launch when a hit will carry the target off the island', () => {
    const w = sandbox();
    place(w, 1, ARENA.ringRadii[3] - 2, 0);
    w.applyHit(w.warlocks[1]!, 0, 1, 0, 9, 14);
    const launch = w.drainEvents().find((e) => e.type === 'launch');
    expect(launch && launch.type === 'launch' && launch.ringOut).toBe(true);

    place(w, 1, 0, 0);
    w.warlocks[1]!.knockVel.x = 0;
    w.applyHit(w.warlocks[1]!, 0, 1, 0, 0, 6);
    const l2 = w.drainEvents().find((e) => e.type === 'launch');
    expect(l2 === undefined || (l2.type === 'launch' && !l2.ringOut)).toBe(true);
  });

  it('respects loadouts and tumble casting rules', () => {
    const w = sandbox();
    const a = w.warlocks[0]!;
    a.loadout = ['fireball', 'blink'];
    expect(w.canCast(a, 'hook')).toBe(false);
    a.tumble = 1;
    expect(w.canCast(a, 'fireball')).toBe(false);
    expect(w.canCast(a, 'blink')).toBe(true);
  });

  it('bot matches use the new spells', () => {
    const used = new Set<string>();
    let runes = 0;
    for (const seed of [5, 6, 7]) {
      const w = new World({ seed, count: 10, humanId: -1 });
      for (let i = 0; i < Math.round((ROUND.countdown + ROUND.duration + 1) / DT) && w.phase !== 'over'; i++) {
        w.step();
        for (const e of w.drainEvents()) {
          if (e.type === 'cast') used.add(e.spell);
          if (e.type === 'runePickup') runes++;
        }
      }
    }
    for (const s of ['fireball', 'hook', 'blink', 'homing', 'charge', 'wall']) expect(used, s).toContain(s);
    expect(runes).toBeGreaterThan(2);
  });
});
