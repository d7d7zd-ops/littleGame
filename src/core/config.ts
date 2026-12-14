/** All gameplay tuning lives here. Units: metres, seconds. */
export const SIM_HZ = 60;
export const DT = 1 / SIM_HZ;

export const ARENA = {
  /** Outer radius of each ring, innermost first. Ring 0 never collapses. */
  ringRadii: [7, 12, 17, 22] as const,
  /** Seconds into the round when the outermost living ring starts warning. */
  firstCollapseAt: 12,
  collapseInterval: 11,
  warnDuration: 3,
};

export const WARLOCK = {
  radius: 0.75,
  maxHp: 100,
  moveSpeed: 6.2,
  accel: 38,
  /** Ground friction (per second exponential decay of excess velocity). */
  friction: 3.2,
  /** Friction while tumbling: slides further. */
  tumbleFriction: 1.15,
  /** Mass used in warlock–warlock pushes. */
  mass: 1,
  /** Each point of damage taken adds this fraction to knockback received. */
  knockbackScale: 0.012,
  tumbleBase: 0.35,
  tumblePerImpulse: 0.028,
  /** Control while tumbling (0..1). */
  tumbleControl: 0.12,
  lavaDps: 14,
  /** Lava damage ramps up the longer you stay in. */
  lavaRampPerSec: 0.6,
  spawnRadius: 9.5,
};

export const ROUND = {
  duration: 45,
  /** Seconds before input is enabled (3-2-1 countdown). */
  countdown: 2.2,
};

export interface SpellTuning {
  cooldown: number;
  [k: string]: number;
}

export const SPELLS = {
  fireball: {
    cooldown: 1.55,
    speed: 19,
    radius: 0.5,
    range: 26,
    damage: 9,
    knockback: 14,
    castDelay: 0.08,
  },
  blink: {
    cooldown: 6,
    range: 7.5,
  },
} satisfies Record<string, SpellTuning>;
