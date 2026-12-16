import { MATCH, SHOP } from './config';
import { neutralPassive, SCHOOL_IDS, SCHOOLS, type SchoolId, type SkinId } from './meta';
import { rollModifiers, type ModifierId } from './modifiers';
import { RELICS, type RelicId } from './relics';
import { Rng } from './rng';
import type { PersonalityId, SpellId } from './types';
import { emptyLevels, priceOf, STARTER_SPELLS, UNLOCKABLE_SPELLS, type ShopItem, type SpellLevels } from './upgrades';
import { World, type RosterEntry } from './world';

export interface Competitor extends RosterEntry {
  id: number;
  isHuman: boolean;
  gold: number;
  points: number;
  kills: number;
  ringOuts: number;
  damage: number;
  runes: number;
  wins: number;
  goldEarned: number;
  /** Results of the most recent round. */
  lastPlacement: number;
  lastPoints: number;
  lastGold: number;
}

export interface MatchOptions {
  seed: number;
  /** Total competitors (human included). */
  count: number;
  /** Human id or -1 for an all-bot match. */
  humanId: number;
  rounds?: number;
  /** Human's chosen school and skin (bots get random schools). */
  humanSchool?: SchoolId;
  humanSkin?: SkinId;
  /** Starting relic for the human (rewarded ad). */
  relic?: RelicId | null;
  /** Bot skill range for this match (rank-scaled). */
  botSkill?: [number, number];
  /** First-round new-player grace in fight seconds (tutorial). */
  humanGrace?: number;
}

const NAMES = [
  'Morwen', 'Vexor', 'Ashka', 'Grimble', 'Sylra', 'Kaltor', 'Nyx', 'Brann', 'Ilsa', 'Zorvek', 'Quill', 'Ember',
  'Thorne', 'Wisp', 'Orla', 'Drevin',
];
const PERSONALITIES: PersonalityId[] = ['aggressive', 'sniper', 'runeHunter'];

/** What each personality wants from the shop, in priority order. */
const BOT_WISHLIST: Record<PersonalityId, ShopItem[]> = {
  aggressive: [
    { kind: 'unlock', spell: 'hook' }, { kind: 'upgrade', spell: 'fireball', track: 'power' },
    { kind: 'unlock', spell: 'charge' }, { kind: 'upgrade', spell: 'charge', track: 'power' },
    { kind: 'upgrade', spell: 'hook', track: 'cd' }, { kind: 'upgrade', spell: 'fireball', track: 'cd' },
    { kind: 'upgrade', spell: 'fireball', track: 'power' }, { kind: 'upgrade', spell: 'blink', track: 'cd' },
  ],
  sniper: [
    { kind: 'unlock', spell: 'homing' }, { kind: 'upgrade', spell: 'fireball', track: 'range' },
    { kind: 'unlock', spell: 'wall' }, { kind: 'upgrade', spell: 'homing', track: 'power' },
    { kind: 'upgrade', spell: 'fireball', track: 'cd' }, { kind: 'upgrade', spell: 'wall', track: 'cd' },
    { kind: 'upgrade', spell: 'fireball', track: 'power' }, { kind: 'upgrade', spell: 'homing', track: 'cd' },
  ],
  runeHunter: [
    { kind: 'unlock', spell: 'charge' }, { kind: 'upgrade', spell: 'blink', track: 'cd' },
    { kind: 'unlock', spell: 'homing' }, { kind: 'upgrade', spell: 'fireball', track: 'power' },
    { kind: 'upgrade', spell: 'fireball', track: 'cd' }, { kind: 'upgrade', spell: 'charge', track: 'cd' },
    { kind: 'upgrade', spell: 'homing', track: 'power' }, { kind: 'upgrade', spell: 'blink', track: 'range' },
  ],
};

/**
 * A multi-round match: persistent roster, points, gold and shop purchases between rounds.
 * Pure logic (no rendering); builds a fresh World for every round.
 */
export class Match {
  readonly roster: Competitor[];
  readonly rounds: number;
  readonly humanId: number;
  /** Rounds completed so far. */
  round = 0;
  private readonly rng: Rng;
  private readonly seed: number;
  private readonly botSkill?: [number, number];
  private readonly humanGrace: number;
  readonly relic: RelicId | null;
  /** Arena modifier for each round (index 0 = round 1, always 'none'). */
  readonly modifiers: ModifierId[];

  constructor(opts: MatchOptions) {
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed ^ 0x5bd1e995);
    this.rounds = opts.rounds ?? MATCH.rounds;
    this.humanId = opts.humanId;
    this.botSkill = opts.botSkill;
    this.humanGrace = opts.humanGrace ?? 0;
    this.relic = opts.relic ?? null;
    this.modifiers = rollModifiers(this.rounds, new Rng(this.seed ^ 0xa5a5a5a5));
    const names = NAMES.slice();
    for (let i = names.length - 1; i > 0; i--) {
      const j = this.rng.int(0, i + 1);
      [names[i], names[j]] = [names[j]!, names[i]!];
    }
    this.roster = [];
    for (let i = 0; i < opts.count; i++) {
      const isHuman = i === opts.humanId;
      this.roster.push({
        id: i,
        isHuman,
        name: isHuman ? 'You' : names[i % names.length]!,
        colorIndex: i,
        personality: PERSONALITIES[(i + this.rng.int(0, 3)) % PERSONALITIES.length]!,
        loadout: [...STARTER_SPELLS],
        levels: emptyLevels(),
        gold: MATCH.startGold,
        points: 0,
        kills: 0,
        ringOuts: 0,
        damage: 0,
        runes: 0,
        wins: 0,
        goldEarned: 0,
        lastPlacement: 0,
        lastPoints: 0,
        lastGold: 0,
        school: isHuman ? (opts.humanSchool ?? 'pyro') : this.rng.pick(SCHOOL_IDS),
        skin: isHuman ? (opts.humanSkin ?? 'apprentice') : 'apprentice',
        passive: neutralPassive(),
        startWard: 0,
      });
    }
    for (const c of this.roster) this.applySchool(c);
    if (this.relic && opts.humanId >= 0) this.applyRelic(this.roster[opts.humanId]!, this.relic);
  }

  private applySchool(c: Competitor): void {
    const s = SCHOOLS[c.school ?? 'pyro'];
    if (s.spell && !c.loadout.includes(s.spell)) c.loadout.push(s.spell);
    c.levels[s.upgrade.spell][s.upgrade.track]++;
    c.passive = { ...neutralPassive(), ...s.passive };
  }

  private applyRelic(c: Competitor, relic: RelicId): void {
    if (!RELICS[relic]) return;
    switch (relic) {
      case 'coin':
        c.gold += 80;
        break;
      case 'tome': {
        const options = UNLOCKABLE_SPELLS.filter((s) => !c.loadout.includes(s));
        if (options.length && c.loadout.length < SHOP.maxSpells) c.loadout.push(this.rng.pick(options));
        else c.gold += 60;
        break;
      }
      case 'heart':
        c.levels.fireball.power = Math.min(SHOP.maxLevel, c.levels.fireball.power + 1);
        c.levels.fireball.cd = Math.min(SHOP.maxLevel, c.levels.fireball.cd + 1);
        break;
      case 'aegis':
        c.startWard = 6;
        break;
      case 'boots':
        c.passive!.speedMul *= 1.08;
        break;
    }
  }

  /** Modifier of the round about to be played. */
  get nextModifier(): ModifierId {
    return this.modifiers[Math.min(this.round, this.rounds - 1)] ?? 'none';
  }

  get isOver(): boolean {
    return this.round >= this.rounds;
  }

  /** 1-based number of the round about to be played (or just played when over). */
  get currentRound(): number {
    return Math.min(this.rounds, this.round + 1);
  }

  createWorld(): World {
    return new World({
      seed: (this.seed + (this.round + 1) * 0x9e3779b1) >>> 0,
      count: this.roster.length,
      humanId: this.humanId,
      roster: this.roster,
      botSkill: this.botSkill,
      humanGrace: this.round === 0 ? this.humanGrace : 0,
      modifier: this.modifiers[this.round] ?? 'none',
    });
  }

  /** Score a finished round: points, gold, totals. */
  finishRound(world: World): void {
    for (const w of world.warlocks) {
      const c = this.roster[w.id]!;
      const place = Math.max(1, w.placement || world.warlocks.length);
      const pts = (MATCH.placementPoints[place - 1] ?? 0) + w.kills * MATCH.pointsPerKill;
      const gold =
        MATCH.goldBase +
        w.kills * MATCH.goldPerKill +
        w.runesTaken * MATCH.goldPerRune +
        (MATCH.placementGold[place - 1] ?? MATCH.placementGoldOther);
      c.lastPlacement = place;
      c.lastPoints = pts;
      c.lastGold = gold;
      c.points += pts;
      c.gold += gold;
      c.goldEarned += gold;
      c.kills += w.kills;
      c.ringOuts += w.ringOuts;
      c.damage += Math.round(w.damageDealt);
      c.runes += w.runesTaken;
      if (place === 1) c.wins++;
    }
    this.round++;
  }

  /** Why an item can't be bought right now, or null if it can. */
  blockReason(id: number, item: ShopItem): string | null {
    const c = this.roster[id]!;
    if (item.kind === 'unlock') {
      if (c.loadout.includes(item.spell)) return 'Owned';
      if (c.loadout.length >= SHOP.maxSpells) return 'Slots full';
    } else if (!c.loadout.includes(item.spell)) return 'Locked';
    const price = priceOf(item, c.levels);
    if (price === null) return 'Max';
    if (price > c.gold) return 'Need gold';
    return null;
  }

  buy(id: number, item: ShopItem): boolean {
    if (this.blockReason(id, item) !== null) return false;
    const c = this.roster[id]!;
    c.gold -= priceOf(item, c.levels)!;
    if (item.kind === 'unlock') c.loadout.push(item.spell);
    else c.levels[item.spell][item.track]++;
    return true;
  }

  /** Bots spend their gold following their personality wishlist (with a little randomness). */
  botsShop(): void {
    for (const c of this.roster) {
      if (c.isHuman) continue;
      const wish = BOT_WISHLIST[c.personality];
      for (let guard = 0; guard < 12; guard++) {
        const affordable = wish.filter((it) => this.blockReason(c.id, it) === null);
        if (affordable.length === 0) break;
        // Mostly take the top wish; sometimes pick another to vary builds; sometimes save.
        if (this.rng.next() < 0.12) break;
        const pick = this.rng.next() < 0.75 ? affordable[0]! : this.rng.pick(affordable);
        this.buy(c.id, pick);
      }
    }
  }

  /** Sorted standings: points, then kills, then damage. */
  standings(): Competitor[] {
    return [...this.roster].sort((a, b) => b.points - a.points || b.kills - a.kills || b.damage - a.damage || a.id - b.id);
  }

  get champion(): Competitor {
    return this.standings()[0]!;
  }

  /** Total upgrade levels bought (for UI / tests). */
  static levelsBought(levels: SpellLevels): number {
    let n = 0;
    for (const s of Object.keys(levels) as SpellId[]) n += levels[s].cd + levels[s].power + levels[s].range;
    return n;
  }
}
