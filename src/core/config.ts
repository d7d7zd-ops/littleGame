/** All gameplay tuning lives here. Units: metres, seconds. */
export const SIM_HZ = 60;
export const DT = 1 / SIM_HZ;

export const ARENA = {
  /** Outer radius of each ring, innermost first. Ring 0 never collapses. */
  ringRadii: [7, 12, 17, 22] as const,
  /** Seconds into the round when the outermost living ring starts warning. */
  firstCollapseAt: 13,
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
  knockbackScale: 0.011,
  tumbleBase: 0.35,
  tumblePerImpulse: 0.028,
  /** Control while tumbling (0..1). */
  tumbleControl: 0.12,
  lavaDps: 12,
  /** Lava damage ramps up the longer you stay in. */
  lavaRampPerSec: 0.45,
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
  },
  blink: {
    cooldown: 6,
    range: 7.5,
  },
  hook: {
    cooldown: 7,
    speed: 32,
    radius: 0.45,
    range: 15,
    damage: 4,
    /** Pull impulse toward the caster (scales with damage taken like knockback). */
    pull: 19,
  },
  charge: {
    cooldown: 6.5,
    speed: 24,
    duration: 0.38,
    damage: 7,
    knockback: 17,
    /** Extra contact distance while charging. */
    reach: 0.3,
  },
  wall: {
    cooldown: 9,
    length: 5,
    duration: 3.8,
    /** Distance in front of the caster. */
    offset: 2.3,
  },
  homing: {
    cooldown: 5,
    speed: 12.5,
    radius: 0.45,
    turnRate: 3.1,
    lifetime: 4.2,
    damage: 7,
    knockback: 11.5,
    /** Max distance from the aim point to lock a target. */
    lockRadius: 7,
  },
} satisfies Record<string, SpellTuning>;

export const RUNES = {
  firstAt: 4,
  interval: 6.5,
  maxActive: 3,
  pickupRadius: 1.05,
  /** Seconds a rune stays before fading away. */
  lifetime: 16,
  haste: { duration: 5, speedMul: 1.45 },
  power: { duration: 6, knockbackMul: 1.45 },
  ward: { duration: 6, damageMul: 0.5, knockbackMul: 0.5 },
  heal: { hp: 35, damageTakenReduce: 30 },
};

/** A knockback this strong (after scaling) counts as a launch for highlight detection. */
export const LAUNCH_IMPULSE = 13;

/** Match structure (Phase 3). */
export const MATCH = {
  rounds: 5,
  /** Points by placement (index 0 = 1st). */
  placementPoints: [10, 7, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0],
  pointsPerKill: 2,
  startGold: 40,
  goldBase: 30,
  goldPerKill: 15,
  goldPerRune: 5,
  /** Placement gold bonus (index 0 = 1st). */
  placementGold: [40, 25, 15],
  placementGoldOther: 5,
};

export const SHOP = {
  unlockCost: 60,
  maxSpells: 4,
  maxLevel: 3,
  upgradeCosts: [35, 60, 90],
  upgrade: {
    cdPerLevel: 0.12,
    powerPerLevel: 0.12,
    pullPerLevel: 0.1,
    rangePerLevel: 0.15,
  },
};
