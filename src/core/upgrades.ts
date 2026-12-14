import { SHOP, SPELLS } from './config';
import { SPELL_IDS, type SpellId } from './types';

/** Upgrade tracks available for every spell. */
export type UpgradeTrack = 'cd' | 'power' | 'range';
export const UPGRADE_TRACKS: readonly UpgradeTrack[] = ['cd', 'power', 'range'];

export type TrackLevels = Record<UpgradeTrack, number>;
export type SpellLevels = Record<SpellId, TrackLevels>;

export const emptyLevels = (): SpellLevels => {
  const l = {} as SpellLevels;
  for (const s of SPELL_IDS) l[s] = { cd: 0, power: 0, range: 0 };
  return l;
};

/** Effective tuning of a spell = base config scaled by upgrade levels. */
export type SpellStats<S extends SpellId> = (typeof SPELLS)[S];

const ZERO: TrackLevels = { cd: 0, power: 0, range: 0 };

export function scaledSpell<S extends SpellId>(id: S, lv: TrackLevels = ZERO): SpellStats<S> {
  const base = SPELLS[id] as Record<string, number>;
  const out: Record<string, number> = { ...base };
  const U = SHOP.upgrade;
  out.cooldown = base.cooldown! * (1 - U.cdPerLevel * lv.cd);
  const pw = 1 + U.powerPerLevel * lv.power;
  const rg = 1 + U.rangePerLevel * lv.range;
  if ('knockback' in base) out.knockback = base.knockback! * pw;
  if ('pull' in base) out.pull = base.pull! * (1 + U.pullPerLevel * lv.power);
  if ('radius' in base && id !== 'hook') out.radius = base.radius! * (1 + 0.06 * lv.power);
  if ('range' in base) out.range = base.range! * rg;
  if ('speed' in base) out.speed = base.speed! * rg;
  if ('length' in base) out.length = base.length! * rg;
  if ('lockRadius' in base) out.lockRadius = base.lockRadius! * rg;
  return out as SpellStats<S>;
}

/** Shop items. */
export type ShopItem = { kind: 'unlock'; spell: SpellId } | { kind: 'upgrade'; spell: SpellId; track: UpgradeTrack };

export const STARTER_SPELLS: readonly SpellId[] = ['fireball', 'blink'];
export const UNLOCKABLE_SPELLS: readonly SpellId[] = ['hook', 'homing', 'charge', 'wall'];

/** Price of an item for this level state, or null if it cannot be bought (maxed). */
export function priceOf(item: ShopItem, levels: SpellLevels): number | null {
  if (item.kind === 'unlock') return SHOP.unlockCost;
  const lvl = levels[item.spell][item.track];
  if (lvl >= SHOP.maxLevel) return null;
  return SHOP.upgradeCosts[lvl]!;
}

/** Human-readable stat delta for a track (UI tooltips). */
export function trackLabel(track: UpgradeTrack): string {
  return track === 'cd' ? 'Cooldown' : track === 'power' ? 'Power' : 'Range';
}
