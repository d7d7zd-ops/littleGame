import type { Rng } from './rng';

export type RelicId = 'coin' | 'tome' | 'heart' | 'aegis' | 'boots';

export interface RelicDef {
  id: RelicId;
  name: string;
  text: string;
  /** Icon colour (UI). */
  color: string;
}

export const RELICS: Record<RelicId, RelicDef> = {
  coin: { id: 'coin', name: "Philosopher's Coin", text: '+80 starting gold.', color: '#ffd24a' },
  tome: { id: 'tome', name: 'Forbidden Tome', text: 'Unlock a random spell for free.', color: '#b46bff' },
  heart: { id: 'heart', name: 'Ember Heart', text: 'Fireball starts at Power 1 and Cooldown 1 (extra).', color: '#ff5a2a' },
  aegis: { id: 'aegis', name: 'Aegis Charm', text: 'Start every round with a 6s Ward.', color: '#6ac8ff' },
  boots: { id: 'boots', name: 'Windstep Boots', text: 'Move 8% faster all match.', color: '#c8ff5a' },
};
export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

/** Three distinct relics to choose from. */
export function rollRelicOffer(rng: Rng): RelicId[] {
  const pool = RELIC_IDS.slice();
  const out: RelicId[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(rng.int(0, pool.length), 1)[0]!);
  return out;
}
