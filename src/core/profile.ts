import { essenceReward, RANKS, rankIndex, SCHOOLS, SKINS, trophyDelta, type RankDef, type SchoolDef, type SchoolId, type SkinId } from './meta';
import { RELICS, type RelicId } from './relics';

export const PROFILE_VERSION = 1;

export interface Profile {
  v: number;
  trophies: number;
  bestTrophies: number;
  essence: number;
  school: SchoolId;
  skin: SkinId;
  ownedSkins: SkinId[];
  matches: number;
  championships: number;
  /** Relic claimed via rewarded ad, consumed by the next match. */
  pendingRelic: RelicId | null;
  /** First-match coaching finished or skipped. */
  tutorialDone: boolean;
}

export const defaultProfile = (): Profile => ({
  v: PROFILE_VERSION,
  trophies: 0,
  bestTrophies: 0,
  essence: 0,
  school: 'pyro',
  skin: 'apprentice',
  ownedSkins: ['apprentice'],
  matches: 0,
  championships: 0,
  pendingRelic: null,
  tutorialDone: false,
});

const num = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : d);

/** Parse a saved blob; anything missing or malformed falls back to defaults. Never throws. */
export function parseProfile(raw: string | null | undefined): Profile {
  const p = defaultProfile();
  if (!raw) return p;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== 'object') return p;
  } catch {
    return p;
  }
  p.trophies = num(o.trophies, 0);
  p.bestTrophies = Math.max(p.trophies, num(o.bestTrophies, 0));
  p.essence = num(o.essence, 0);
  p.matches = num(o.matches, 0);
  p.championships = num(o.championships, 0);
  if (Array.isArray(o.ownedSkins)) {
    p.ownedSkins = Array.from(new Set(['apprentice', ...o.ownedSkins.filter((s): s is SkinId => typeof s === 'string' && s in SKINS)])) as SkinId[];
  }
  if (typeof o.skin === 'string' && p.ownedSkins.includes(o.skin as SkinId)) p.skin = o.skin as SkinId;
  if (typeof o.school === 'string' && o.school in SCHOOLS && isSchoolUnlocked(p, o.school as SchoolId)) p.school = o.school as SchoolId;
  // Returning players (any match played) never see the tutorial again.
  p.tutorialDone = o.tutorialDone === true || p.matches > 0;
  if (typeof o.pendingRelic === 'string' && o.pendingRelic in RELICS) p.pendingRelic = o.pendingRelic as RelicId;
  return p;
}

export const serializeProfile = (p: Profile): string => JSON.stringify(p);

/** Schools unlock by best rank reached (never re-lock after a trophy drop). */
export function isSchoolUnlocked(p: Profile, id: SchoolId): boolean {
  return rankIndex(Math.max(p.trophies, p.bestTrophies)) >= SCHOOLS[id].rank;
}

export function skinBlockReason(p: Profile, id: SkinId): string | null {
  const s = SKINS[id];
  if (p.ownedSkins.includes(id)) return null;
  if (rankIndex(p.bestTrophies) < s.rank) return `${RANKS[s.rank]!.name} rank`;
  if (p.essence < s.price) return 'Need essence';
  return null;
}

/** Buy (if needed) and equip a skin. Returns false if blocked. */
export function buyOrEquipSkin(p: Profile, id: SkinId): boolean {
  if (!p.ownedSkins.includes(id)) {
    if (skinBlockReason(p, id) !== null) return false;
    p.essence -= SKINS[id].price;
    p.ownedSkins.push(id);
  }
  p.skin = id;
  return true;
}

export interface MatchAward {
  place: number;
  trophies: number;
  essence: number;
  rankUp: RankDef | null;
  newSchools: SchoolDef[];
}

/** Apply a finished match to the profile. */
export function awardMatch(p: Profile, place: number, kills: number, competitors = 10): MatchAward {
  const beforeBest = rankIndex(p.bestTrophies);
  const before = rankIndex(p.trophies);
  const dt = trophyDelta(place);
  p.trophies = Math.max(0, p.trophies + dt);
  p.bestTrophies = Math.max(p.bestTrophies, p.trophies);
  const ess = essenceReward(place, kills, competitors);
  p.essence += ess;
  p.matches++;
  if (place === 1) p.championships++;
  const after = rankIndex(p.trophies);
  const afterBest = rankIndex(p.bestTrophies);
  const newSchools = Object.values(SCHOOLS).filter((s) => s.rank > beforeBest && s.rank <= afterBest);
  return { place, trophies: dt, essence: ess, rankUp: after > before ? RANKS[after]! : null, newSchools };
}
