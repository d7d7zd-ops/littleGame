import type { SpellId, Warlock } from '../types';
import type { World } from '../world';

export interface SpellDef {
  id: SpellId;
  /** Base cooldown in seconds (upgrades modify this in later phases). */
  cooldown: number;
  /** Seconds of cast lock (no other casting) after a successful cast. */
  castLock: number;
  /** Attempt to cast. Returns true on success (cooldown is then applied by the caller). */
  cast(world: World, caster: Warlock, aimX: number, aimY: number): boolean;
}
