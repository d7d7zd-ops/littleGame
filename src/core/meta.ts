import type { SpellId } from './types';
import type { UpgradeTrack } from './upgrades';

// ------------------------------------------------------------------ ranks

export interface RankDef {
  id: string;
  name: string;
  min: number;
}

export const RANKS: readonly RankDef[] = [
  { id: 'bronze', name: 'Bronze', min: 0 },
  { id: 'silver', name: 'Silver', min: 150 },
  { id: 'gold', name: 'Gold', min: 400 },
  { id: 'platinum', name: 'Platinum', min: 800 },
  { id: 'diamond', name: 'Diamond', min: 1300 },
  { id: 'archmage', name: 'Archmage', min: 2000 },
];

export function rankIndex(trophies: number): number {
  let i = 0;
  for (let k = 0; k < RANKS.length; k++) if (trophies >= RANKS[k]!.min) i = k;
  return i;
}

export function rankOf(trophies: number): RankDef {
  return RANKS[rankIndex(trophies)]!;
}

/** Progress 0..1 toward the next rank (1 at max rank). */
export function rankProgress(trophies: number): number {
  const i = rankIndex(trophies);
  const next = RANKS[i + 1];
  if (!next) return 1;
  const cur = RANKS[i]!.min;
  return (trophies - cur) / (next.min - cur);
}

/** Trophy change by final match standing (index 0 = champion). */
export const TROPHY_DELTA = [40, 28, 18, 10, 4, 0, -4, -8, -12, -15, -15, -15];

export function trophyDelta(place: number): number {
  return TROPHY_DELTA[place - 1] ?? -15;
}

export function essenceReward(place: number, kills: number, competitors = 10): number {
  const base = 20 + Math.max(0, competitors - place) * 4 + kills * 3;
  return place === 1 ? base * 2 : base;
}

/** Bot skill range [lo, hi] for a player rank: bots get sharper as you climb. */
export function botSkillRange(trophies: number): [number, number] {
  const i = rankIndex(trophies);
  const lo = 0.65 + i * 0.06;
  return [lo, lo + 0.3];
}

// ------------------------------------------------------------------ schools

export type SchoolId = 'pyro' | 'gale' | 'arcane' | 'bulwark';

/** Multiplicative passives; 1 = neutral. */
export interface Passive {
  lavaMul: number;
  speedMul: number;
  buffMul: number;
  kbTakenMul: number;
}

export const neutralPassive = (): Passive => ({ lavaMul: 1, speedMul: 1, buffMul: 1, kbTakenMul: 1 });

export interface SchoolDef {
  id: SchoolId;
  name: string;
  /** Minimum rank index to unlock. */
  rank: number;
  /** Extra starting spell (free) or null. */
  spell: SpellId | null;
  /** Free upgrade level. */
  upgrade: { spell: SpellId; track: UpgradeTrack };
  passive: Partial<Passive>;
  passiveText: string;
  blurb: string;
}

export const SCHOOLS: Record<SchoolId, SchoolDef> = {
  pyro: {
    id: 'pyro', name: 'Pyromancer', rank: 0, spell: null,
    upgrade: { spell: 'fireball', track: 'power' },
    passive: { lavaMul: 0.8 },
    passiveText: 'Lava burns you 20% slower.',
    blurb: 'Pure firepower. Fireball starts at Power 1.',
  },
  gale: {
    id: 'gale', name: 'Galewalker', rank: 1, spell: 'hook',
    upgrade: { spell: 'blink', track: 'range' },
    passive: { speedMul: 1.08 },
    passiveText: 'Move 8% faster.',
    blurb: 'Starts with Grip Hook. Blink starts at Range 1.',
  },
  arcane: {
    id: 'arcane', name: 'Arcanist', rank: 2, spell: 'homing',
    upgrade: { spell: 'homing', track: 'cd' },
    passive: { buffMul: 1.3 },
    passiveText: 'Rune buffs last 30% longer.',
    blurb: 'Starts with Seeker at Cooldown 1.',
  },
  bulwark: {
    id: 'bulwark', name: 'Bulwark', rank: 3, spell: 'wall',
    upgrade: { spell: 'wall', track: 'cd' },
    passive: { kbTakenMul: 0.88 },
    passiveText: 'Take 12% less knockback.',
    blurb: 'Starts with Mirror Wall at Cooldown 1.',
  },
};
export const SCHOOL_IDS = Object.keys(SCHOOLS) as SchoolId[];

// ------------------------------------------------------------------ skins

export type SkinId = 'apprentice' | 'ember' | 'frost' | 'void' | 'golden' | 'lich';
export type HatStyle = 'bent' | 'crown' | 'spire' | 'horns' | 'halo' | 'skull';

export interface SkinDef {
  id: SkinId;
  name: string;
  price: number;
  /** Minimum rank index to buy. */
  rank: number;
  hat: HatStyle;
  /** Colours as hex; null = derive from team colour. */
  cloak: string | null;
  trim: string | null;
  eyes: string | null;
  trail: string | null;
}

export const SKINS: Record<SkinId, SkinDef> = {
  apprentice: { id: 'apprentice', name: 'Apprentice', price: 0, rank: 0, hat: 'bent', cloak: null, trim: null, eyes: null, trail: null },
  ember: { id: 'ember', name: 'Ember Lord', price: 150, rank: 0, hat: 'crown', cloak: '#2a0c06', trim: '#ff6a1a', eyes: '#ffd27a', trail: '#ff7a20' },
  frost: { id: 'frost', name: 'Frost Seer', price: 250, rank: 0, hat: 'spire', cloak: '#16243a', trim: '#8ae8ff', eyes: '#d8fbff', trail: '#9ae6ff' },
  void: { id: 'void', name: 'Void Walker', price: 400, rank: 1, hat: 'horns', cloak: '#0c0614', trim: '#a24aff', eyes: '#e07aff', trail: '#8a3aff' },
  golden: { id: 'golden', name: 'Golden Sage', price: 600, rank: 2, hat: 'halo', cloak: '#f2ead8', trim: '#ffc83a', eyes: '#fff2b0', trail: '#ffd25a' },
  lich: { id: 'lich', name: 'Bone Lich', price: 900, rank: 4, hat: 'skull', cloak: '#1a1c16', trim: '#d8e0c8', eyes: '#7aff8a', trail: '#6aff7a' },
};
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
