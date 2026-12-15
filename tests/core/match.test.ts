import { describe, expect, it } from 'vitest';
import { MATCH, SHOP, SPELLS } from '../../src/core/config';
import { Match } from '../../src/core/match';
import { scaledSpell } from '../../src/core/upgrades';

function playRound(m: Match) {
  const w = m.createWorld();
  while (w.phase !== 'over') {
    w.step();
    w.drainEvents();
  }
  m.finishRound(w);
  return w;
}

describe('upgrades', () => {
  it('scales cooldown, power and range per level', () => {
    const s = scaledSpell('fireball', { cd: 2, power: 3, range: 1 });
    expect(s.cooldown).toBeCloseTo(SPELLS.fireball.cooldown * (1 - 2 * SHOP.upgrade.cdPerLevel));
    expect(s.knockback).toBeCloseTo(SPELLS.fireball.knockback * (1 + 3 * SHOP.upgrade.powerPerLevel));
    expect(s.range).toBeCloseTo(SPELLS.fireball.range * (1 + SHOP.upgrade.rangePerLevel));
    expect(s.speed).toBeGreaterThan(SPELLS.fireball.speed);
    expect(scaledSpell('wall', { cd: 0, power: 0, range: 2 }).length).toBeGreaterThan(SPELLS.wall.length);
    expect(scaledSpell('hook', { cd: 0, power: 1, range: 0 }).pull).toBeGreaterThan(SPELLS.hook.pull);
  });

  it('applies upgraded cooldowns and stats inside the World', () => {
    const m = new Match({ seed: 1, count: 2, humanId: 0 });
    m.roster[0]!.levels.fireball.cd = 3;
    m.roster[0]!.levels.fireball.power = 2;
    const w = m.createWorld();
    const me = w.warlocks[0]!;
    me.cooldowns.fireball = 0;
    w.time = w.fightStart;
    w.step(new Map([[0, { moveX: 0, moveY: 0, aimX: 5, aimY: 0, cast: 'fireball' as const }]]));
    expect(me.cooldowns.fireball).toBeCloseTo(SPELLS.fireball.cooldown * (1 - 3 * SHOP.upgrade.cdPerLevel), 1);
    expect(w.projectiles[0]!.knockback).toBeCloseTo(SPELLS.fireball.knockback * (1 + 2 * SHOP.upgrade.powerPerLevel));
  });
});

describe('match', () => {
  it('starts everyone with fireball + blink (+ school spell) and starting gold', () => {
    const m = new Match({ seed: 2, count: 10, humanId: 0 });
    for (const c of m.roster) {
      expect(c.loadout.slice(0, 2)).toEqual(['fireball', 'blink']);
      expect(c.loadout.length).toBeLessThanOrEqual(3);
      expect(c.gold).toBe(MATCH.startGold);
    }
    // Default human school is Pyromancer: no extra spell, Fireball Power 1.
    expect(m.roster[0]!.loadout).toEqual(['fireball', 'blink']);
    expect(m.roster[0]!.levels.fireball.power).toBe(1);
    expect(m.roster[0]!.name).toBe('You');
    const w = m.createWorld();
    expect(w.warlocks[0]!.loadout).toEqual(['fireball', 'blink']);
    expect(w.canCast(w.warlocks[0]!, 'hook')).toBe(false);
  });

  it('awards points and gold from placement, kills and runes', () => {
    const m = new Match({ seed: 3, count: 10, humanId: -1 });
    const w = playRound(m);
    for (const wl of w.warlocks) {
      const c = m.roster[wl.id]!;
      const place = wl.placement;
      expect(c.lastPoints).toBe((MATCH.placementPoints[place - 1] ?? 0) + wl.kills * MATCH.pointsPerKill);
      const placeGold = MATCH.placementGold[place - 1] ?? MATCH.placementGoldOther;
      expect(c.lastGold).toBe(MATCH.goldBase + wl.kills * MATCH.goldPerKill + wl.runesTaken * MATCH.goldPerRune + placeGold);
      expect(c.gold).toBe(MATCH.startGold + c.lastGold);
    }
    expect(m.round).toBe(1);
    const places = w.warlocks.map((x) => x.placement).sort((a, b) => a - b);
    expect(places).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('validates purchases: gold, slots, duplicates and level caps', () => {
    const m = new Match({ seed: 4, count: 2, humanId: 0 });
    const me = m.roster[0]!;
    me.gold = 1000;
    expect(m.buy(0, { kind: 'upgrade', spell: 'hook', track: 'cd' })).toBe(false); // locked
    expect(m.buy(0, { kind: 'unlock', spell: 'hook' })).toBe(true);
    expect(m.buy(0, { kind: 'unlock', spell: 'hook' })).toBe(false); // owned
    expect(m.buy(0, { kind: 'unlock', spell: 'wall' })).toBe(true);
    expect(m.blockReason(0, { kind: 'unlock', spell: 'homing' })).toBe('Slots full');
    for (let i = 0; i < SHOP.maxLevel; i++) expect(m.buy(0, { kind: 'upgrade', spell: 'fireball', track: 'range' })).toBe(true);
    expect(m.blockReason(0, { kind: 'upgrade', spell: 'fireball', track: 'range' })).toBe('Max');
    const spent = SHOP.unlockCost * 2 + SHOP.upgradeCosts.reduce((a, b) => a + b, 0);
    expect(me.gold).toBe(1000 - spent);
    me.gold = 10;
    expect(m.blockReason(0, { kind: 'upgrade', spell: 'blink', track: 'cd' })).toBe('Need gold');
  });

  it('runs a full 5-round bot match with shopping and a champion; deterministic', () => {
    const run = (seed: number) => {
      const m = new Match({ seed, count: 10, humanId: -1 });
      while (!m.isOver) {
        playRound(m);
        m.botsShop();
      }
      return m;
    };
    const m = run(9);
    expect(m.round).toBe(MATCH.rounds);
    expect(m.isOver).toBe(true);
    const champ = m.champion;
    for (const c of m.roster) expect(champ.points).toBeGreaterThanOrEqual(c.points);
    const bought = m.roster.filter((c) => c.loadout.length > 2 || Match.levelsBought(c.levels) > 0).length;
    expect(bought).toBeGreaterThan(7);
    for (const c of m.roster) expect(c.gold).toBeGreaterThanOrEqual(0);
    const sig = (x: Match) => x.standings().map((c) => `${c.id}:${c.points}:${c.loadout.join('+')}`).join('|');
    expect(sig(run(9))).toBe(sig(m));
  });
});
