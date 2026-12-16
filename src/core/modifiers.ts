import type { Rng } from './rng';

/** Per-round arena modifiers (roguelite variety). Round 1 of a match is always 'none'. */
export type ModifierId = 'none' | 'meteors' | 'ice' | 'gale' | 'frenzy' | 'quake' | 'heavy' | 'runestorm';

export interface ModifierDef {
  id: ModifierId;
  name: string;
  /** One-line rule text for HUD / shop preview. */
  text: string;
  /** Accent colour for UI. */
  color: string;
}

export const MODIFIERS: Record<ModifierId, ModifierDef> = {
  none: { id: 'none', name: 'Classic', text: 'No twists. Pure brawling.', color: '#ffd36a' },
  meteors: { id: 'meteors', name: 'Meteor Shower', text: 'Meteors rain down. Leave the red circles!', color: '#ff6a2a' },
  ice: { id: 'ice', name: 'Frozen Island', text: 'Slippery ground: everyone slides farther.', color: '#8ae8ff' },
  gale: { id: 'gale', name: 'Howling Gale', text: 'A shifting wind pushes mages and spells.', color: '#c8f0ff' },
  frenzy: { id: 'frenzy', name: 'Arcane Frenzy', text: 'All spell cooldowns are 40% shorter.', color: '#c07aff' },
  quake: { id: 'quake', name: 'Earthquake', text: 'The island crumbles much faster.', color: '#d8a060' },
  heavy: { id: 'heavy', name: 'Heavy Hitters', text: 'All knockback is 20% stronger.', color: '#ff4a5a' },
  runestorm: { id: 'runestorm', name: 'Rune Storm', text: 'Runes appear twice as often.', color: '#9affb0' },
};

export const RANDOM_MODIFIERS: readonly ModifierId[] = ['meteors', 'ice', 'gale', 'frenzy', 'quake', 'heavy', 'runestorm'];

/** Numeric effects consumed by the World. Neutral values = 1 / false. */
export interface ModifierRules {
  kbMul: number;
  cdMul: number;
  /** Knockback friction multiplier (lower = slides farther). */
  frictionMul: number;
  /** Walk acceleration multiplier (lower = icier steering). */
  accelMul: number;
  runeIntervalMul: number;
  runeMaxActive: number;
  collapseFirstAt: number;
  collapseInterval: number;
  meteors: boolean;
  /** Wind acceleration (m/s²); 0 = calm. */
  wind: number;
}

export const METEOR = {
  /** Seconds between strikes (randomised ±30%). */
  interval: 2.2,
  firstAt: 3,
  /** Warning time before impact. */
  warn: 1.35,
  radius: 3.1,
  damage: 8,
  knockback: 15,
};

export function rulesFor(id: ModifierId, base: { firstCollapseAt: number; collapseInterval: number; runeMax: number }): ModifierRules {
  const r: ModifierRules = {
    kbMul: 1,
    cdMul: 1,
    frictionMul: 1,
    accelMul: 1,
    runeIntervalMul: 1,
    runeMaxActive: base.runeMax,
    collapseFirstAt: base.firstCollapseAt,
    collapseInterval: base.collapseInterval,
    meteors: false,
    wind: 0,
  };
  switch (id) {
    case 'meteors':
      r.meteors = true;
      break;
    case 'ice':
      r.frictionMul = 0.62;
      r.accelMul = 0.5;
      break;
    case 'gale':
      r.wind = 2.6;
      break;
    case 'frenzy':
      r.cdMul = 0.6;
      break;
    case 'quake':
      r.collapseFirstAt = 8;
      r.collapseInterval = 7.5;
      break;
    case 'heavy':
      r.kbMul = 1.2;
      break;
    case 'runestorm':
      r.runeIntervalMul = 0.5;
      r.runeMaxActive = base.runeMax + 2;
      break;
    default:
      break;
  }
  return r;
}

/** Modifier per round: round 1 is 'none', then random without repeating the previous round. */
export function rollModifiers(rounds: number, rng: Rng): ModifierId[] {
  const out: ModifierId[] = ['none'];
  for (let i = 1; i < rounds; i++) {
    const prev = out[i - 1];
    const pool = RANDOM_MODIFIERS.filter((m) => m !== prev);
    out.push(rng.pick(pool));
  }
  return out;
}

/** Wind direction (radians) at a given fight time: slowly rotating. */
export const windAngle = (fightTime: number, seed: number): number => (seed % 628) / 100 + fightTime * 0.22;
