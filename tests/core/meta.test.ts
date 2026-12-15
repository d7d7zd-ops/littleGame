import { describe, expect, it } from 'vitest';
import { DT, RUNES, WARLOCK } from '../../src/core/config';
import { Match } from '../../src/core/match';
import { botSkillRange, essenceReward, rankIndex, rankOf, rankProgress, RANKS, SCHOOLS, trophyDelta } from '../../src/core/meta';
import { Rng } from '../../src/core/rng';
import { rollRelicOffer } from '../../src/core/relics';

describe('ranks & rewards', () => {
  it('maps trophies to ranks with progress', () => {
    expect(rankOf(0).id).toBe('bronze');
    expect(rankOf(149).id).toBe('bronze');
    expect(rankOf(150).id).toBe('silver');
    expect(rankOf(5000).id).toBe('archmage');
    expect(rankProgress(75)).toBeCloseTo(0.5);
    expect(rankProgress(9999)).toBe(1);
    expect(rankIndex(RANKS[3]!.min)).toBe(3);
  });
  it('rewards trophies and essence by standing', () => {
    expect(trophyDelta(1)).toBeGreaterThan(trophyDelta(2));
    expect(trophyDelta(10)).toBeLessThan(0);
    expect(essenceReward(1, 3)).toBe((20 + 9 * 4 + 9) * 2);
    expect(essenceReward(10, 0)).toBe(20);
  });
  it('makes bots sharper at higher ranks', () => {
    const [lo0] = botSkillRange(0);
    const [lo5] = botSkillRange(2500);
    expect(lo5).toBeGreaterThan(lo0);
  });
});

describe('schools, passives & relics', () => {
  it('applies school kits to the human', () => {
    for (const id of Object.keys(SCHOOLS) as (keyof typeof SCHOOLS)[]) {
      const s = SCHOOLS[id];
      const m = new Match({ seed: 1, count: 2, humanId: 0, humanSchool: id });
      const me = m.roster[0]!;
      if (s.spell) expect(me.loadout).toContain(s.spell);
      expect(me.levels[s.upgrade.spell][s.upgrade.track]).toBe(1);
      const w = m.createWorld();
      expect(w.warlocks[0]!.school).toBe(id);
    }
  });

  it('passives change lava damage, knockback taken and buff duration', () => {
    const lava = (school: 'pyro' | 'gale') => {
      const m = new Match({ seed: 2, count: 2, humanId: 0, humanSchool: school });
      const w = m.createWorld();
      w.time = w.fightStart;
      const me = w.warlocks[0]!;
      me.pos.x = me.prevPos.x = 30;
      me.pos.y = me.prevPos.y = 0;
      for (let i = 0; i < 60; i++) w.step();
      return WARLOCK.maxHp - me.hp;
    };
    expect(lava('pyro')).toBeLessThan(lava('gale') * 0.85);

    const kb = (school: 'bulwark' | 'gale') => {
      const m = new Match({ seed: 2, count: 2, humanId: 0, humanSchool: school });
      const w = m.createWorld();
      w.applyHit(w.warlocks[0]!, 1, 1, 0, 0, 10);
      return w.warlocks[0]!.knockVel.x;
    };
    expect(kb('bulwark')).toBeCloseTo(kb('gale') * 0.88, 4);
    expect(SCHOOLS.arcane.passive.buffMul).toBeGreaterThan(1);
    expect(RUNES.haste.duration).toBeGreaterThan(0);
  });

  it('applies relics', () => {
    const base = new Match({ seed: 3, count: 2, humanId: 0 }).roster[0]!;
    expect(new Match({ seed: 3, count: 2, humanId: 0, relic: 'coin' }).roster[0]!.gold).toBe(base.gold + 80);
    expect(new Match({ seed: 3, count: 2, humanId: 0, relic: 'tome' }).roster[0]!.loadout.length).toBe(base.loadout.length + 1);
    const heart = new Match({ seed: 3, count: 2, humanId: 0, relic: 'heart' }).roster[0]!;
    expect(heart.levels.fireball.cd).toBe(base.levels.fireball.cd + 1);
    const aegis = new Match({ seed: 3, count: 2, humanId: 0, relic: 'aegis' });
    const w = aegis.createWorld();
    for (let i = 0; i < Math.ceil(w.fightStart / DT) + 1; i++) w.step();
    expect(w.warlocks[0]!.buffs.ward).toBeGreaterThan(5);
    expect(new Match({ seed: 3, count: 2, humanId: 0, relic: 'boots' }).roster[0]!.passive!.speedMul).toBeCloseTo(1.08);
    const offer = rollRelicOffer(new Rng(5));
    expect(new Set(offer).size).toBe(3);
  });
});

import { awardMatch, buyOrEquipSkin, defaultProfile, isSchoolUnlocked, parseProfile, serializeProfile } from '../../src/core/profile';

describe('profile', () => {
  it('round-trips and survives corrupt data', () => {
    const p = defaultProfile();
    p.trophies = 420;
    p.bestTrophies = 420;
    p.essence = 77;
    p.school = 'arcane';
    const q = parseProfile(serializeProfile(p));
    expect(q).toEqual(p);
    expect(parseProfile('{not json')).toEqual(defaultProfile());
    expect(parseProfile(null)).toEqual(defaultProfile());
    const weird = parseProfile(JSON.stringify({ trophies: -5, essence: 'x', skin: 'lich', ownedSkins: ['nope'], school: 'bulwark', pendingRelic: 'zzz' }));
    expect(weird.trophies).toBe(0);
    expect(weird.essence).toBe(0);
    expect(weird.skin).toBe('apprentice');
    expect(weird.school).toBe('pyro'); // locked at Bronze
    expect(weird.pendingRelic).toBeNull();
  });

  it('awards matches, ranks up and unlocks schools', () => {
    const p = defaultProfile();
    p.trophies = 130;
    p.bestTrophies = 130;
    expect(isSchoolUnlocked(p, 'gale')).toBe(false);
    const a = awardMatch(p, 1, 4);
    expect(a.trophies).toBeGreaterThan(0);
    expect(a.rankUp?.id).toBe('silver');
    expect(a.newSchools.map((s) => s.id)).toEqual(['gale']);
    expect(isSchoolUnlocked(p, 'gale')).toBe(true);
    const b = awardMatch(p, 10, 0);
    expect(b.trophies).toBeLessThan(0);
    expect(isSchoolUnlocked(p, 'gale')).toBe(true); // best rank keeps it
    expect(p.matches).toBe(2);
  });

  it('buys and equips skins with essence and rank gates', () => {
    const p = defaultProfile();
    expect(buyOrEquipSkin(p, 'ember')).toBe(false);
    p.essence = 1000;
    expect(buyOrEquipSkin(p, 'ember')).toBe(true);
    expect(p.essence).toBe(850);
    expect(p.skin).toBe('ember');
    expect(buyOrEquipSkin(p, 'lich')).toBe(false); // Diamond gate
    expect(buyOrEquipSkin(p, 'apprentice')).toBe(true);
    expect(p.essence).toBe(850);
  });
});

import { DT as DT2 } from '../../src/core/config';

describe('new-player onboarding', () => {
  it('bots ignore the human during the first-round grace period', () => {
    const m = new Match({ seed: 6, count: 10, humanId: 0, humanGrace: 12 });
    const w = m.createWorld();
    expect(w.humanGrace).toBe(12);
    let hitsOnHuman = 0;
    for (let i = 0; i < Math.round((w.fightStart + 8) / DT2); i++) {
      w.step();
      for (const e of w.drainEvents()) if (e.type === 'hit' && e.targetId === 0 && e.cause !== 'slam') hitsOnHuman++;
    }
    // Stray shots can still land, but nobody is aiming at the newcomer.
    expect(hitsOnHuman).toBeLessThanOrEqual(1);
    // Later rounds have no grace.
    w.drainEvents();
    while (!m.isOver && m.round < 1) {
      while (w.phase !== 'over') w.step();
      m.finishRound(w);
    }
    expect(m.createWorld().humanGrace).toBe(0);
  });

  it('marks returning players as having finished the tutorial', () => {
    expect(parseProfile(JSON.stringify({ matches: 3 })).tutorialDone).toBe(true);
    expect(parseProfile(null).tutorialDone).toBe(false);
  });
});
