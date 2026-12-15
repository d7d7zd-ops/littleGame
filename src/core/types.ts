import type { Vec2 } from './math/vec2';
import type { Passive, SchoolId, SkinId } from './meta';
import type { SpellLevels } from './upgrades';

export type SpellId = 'fireball' | 'blink' | 'hook' | 'charge' | 'wall' | 'homing';
export const SPELL_IDS: readonly SpellId[] = ['fireball', 'hook', 'blink', 'homing', 'charge', 'wall'];

/** Per-tick intent for one warlock. Produced by input (player) or AI (bots). Plain numbers only. */
export interface PlayerInput {
  /** Desired move direction; magnitude is clamped to 1. */
  moveX: number;
  moveY: number;
  /** Aim point in world coordinates. */
  aimX: number;
  aimY: number;
  /** Spell the warlock wants to cast this tick (held = keeps trying). */
  cast: SpellId | null;
}

export const emptyInput = (): PlayerInput => ({ moveX: 0, moveY: 0, aimX: 0, aimY: 0, cast: null });

/** Bot behaviour archetypes. */
export type PersonalityId = 'aggressive' | 'sniper' | 'runeHunter';

export type DeathCause = 'lava' | 'blast';

export type RuneKind = 'haste' | 'power' | 'ward' | 'heal';
export const RUNE_KINDS: readonly RuneKind[] = ['haste', 'power', 'ward', 'heal'];

/** Timed buffs (seconds remaining; 0 = inactive). */
export interface Buffs {
  haste: number;
  power: number;
  ward: number;
}

export interface Warlock {
  id: number;
  name: string;
  /** Index into the team colour palette (render-side). */
  colorIndex: number;
  isPlayer: boolean;
  personality: PersonalityId;
  /** Spells this warlock can cast. */
  loadout: SpellId[];
  /** Shop upgrade levels per spell. */
  levels: SpellLevels;
  school: SchoolId;
  /** Cosmetic only (render). */
  skin: SkinId;
  passive: Passive;
  /** Seconds of Ward applied when the fight starts (Aegis relic). */
  startWard: number;

  pos: Vec2;
  prevPos: Vec2;
  /** Self-propelled velocity (walking). */
  walkVel: Vec2;
  /** Externally imparted velocity (knockback), decays with friction. */
  knockVel: Vec2;
  /** Facing angle in radians (atan2(y, x) convention). */
  facing: number;
  prevFacing: number;

  hp: number;
  /** Total damage taken this round: drives knockback multiplier. */
  damageTaken: number;
  alive: boolean;
  deathTime: number;
  deathCause: DeathCause | null;

  /** Seconds of reduced control after a heavy hit. */
  tumble: number;
  /** Peak tumble of the current knockback, for render arcs. */
  tumbleMax: number;
  inLava: boolean;
  lavaTime: number;

  lastHitBy: number;
  lastHitTime: number;

  cooldowns: Record<SpellId, number>;
  /** Short lock after casting (no further casts). */
  castLock: number;
  /** Time of most recent cast, for render casting pose. */
  lastCastTime: number;

  /** Shield charge: seconds remaining and direction. */
  chargeTime: number;
  chargeDirX: number;
  chargeDirY: number;

  buffs: Buffs;

  kills: number;
  /** Kills where the victim ended in the lava. */
  ringOuts: number;
  damageDealt: number;
  runesTaken: number;
  /** 1 = winner. 0 while still alive & round running. */
  placement: number;
}

export type ProjectileKind = 'fireball' | 'hook' | 'homing';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  ownerId: number;
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  radius: number;
  traveled: number;
  range: number;
  damage: number;
  knockback: number;
  alive: boolean;
  bornTime: number;
  /** Homing target (-1 none). */
  targetId: number;
  /** Max turn rate in rad/s (homing only). */
  turnRate: number;
  /** Times reflected by walls. */
  reflections: number;
}

/** A reflective barrier segment (projectiles bounce off). */
export interface Wall {
  id: number;
  ownerId: number;
  /** Centre. */
  x: number;
  y: number;
  /** Unit normal (facing away from the caster). */
  nx: number;
  ny: number;
  halfLen: number;
  born: number;
  expires: number;
}

export interface Rune {
  id: number;
  kind: RuneKind;
  x: number;
  y: number;
  born: number;
}

export type RingState = 'solid' | 'warning' | 'collapsed';

export interface Ring {
  index: number;
  inner: number;
  outer: number;
  state: RingState;
  /** World time the current state began. */
  stateTime: number;
}

export type RoundPhase = 'countdown' | 'fight' | 'over';
