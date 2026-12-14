import { SPELLS, WARLOCK } from '../config';
import type { Rng } from '../rng';
import type { PersonalityId, PlayerInput, Warlock } from '../types';
import type { World } from '../world';

export interface Personality {
  /** Preferred engagement distance. */
  range: number;
  /** 0..1: how much it presses forward vs. keeping position. */
  aggression: number;
  /** Aim error in radians (std-ish). */
  aimError: number;
  /** 0..1: fraction of target velocity it leads. */
  lead: number;
  /** 0..1: chance to notice and dodge an incoming projectile. */
  dodge: number;
  /** Seconds between decisions. */
  reaction: number;
  /** Extra hold on firing after cooldown is ready (seconds). */
  fireHesitation: number;
}

export const PERSONALITY_TABLE: Record<PersonalityId, Personality> = {
  aggressive: { range: 6, aggression: 0.9, aimError: 0.12, lead: 0.6, dodge: 0.45, reaction: 0.14, fireHesitation: 0.05 },
  sniper: { range: 13, aggression: 0.3, aimError: 0.05, lead: 0.95, dodge: 0.6, reaction: 0.2, fireHesitation: 0.25 },
  opportunist: { range: 9, aggression: 0.55, aimError: 0.09, lead: 0.8, dodge: 0.55, reaction: 0.17, fireHesitation: 0.12 },
};

const SAFE_MARGIN = 1.6;

/** Utility-style bot: survive lava > dodge > position on target > fire. */
export class BotBrain {
  readonly p: Personality;
  private targetId = -1;
  private thinkTimer = 0;
  private strafe = 1;
  private strafeTimer = 0;
  private fireDelay = 0;
  private dodgeX = 0;
  private dodgeY = 0;
  private dodgeTimer = 0;
  private readonly seenProj = new Set<number>();
  private readonly out: PlayerInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, cast: null };
  private readonly skill: number;

  constructor(personality: PersonalityId, private readonly rng: Rng) {
    this.p = PERSONALITY_TABLE[personality];
    this.skill = rng.range(0.75, 1.1);
    this.strafe = rng.next() < 0.5 ? -1 : 1;
    this.thinkTimer = rng.range(0, this.p.reaction);
  }

  think(world: World, me: Warlock, dt: number): PlayerInput {
    const o = this.out;
    o.cast = null;
    const rng = this.rng;
    const p = this.p;

    this.thinkTimer -= dt;
    this.strafeTimer -= dt;
    this.dodgeTimer -= dt;
    this.fireDelay -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = rng.range(1.2, 3.2);
      if (rng.next() < 0.6) this.strafe *= -1;
    }

    const r = Math.hypot(me.pos.x, me.pos.y);
    const safe = world.arena.safeRadius - SAFE_MARGIN;

    // --- Target selection (periodic) ---
    if (this.thinkTimer <= 0) {
      this.thinkTimer = p.reaction * rng.range(0.8, 1.4);
      this.targetId = this.pickTarget(world, me);
    }
    const target = this.targetId >= 0 ? world.warlocks[this.targetId] : undefined;
    if (!target || !target.alive) this.targetId = -1;

    let mx = 0;
    let my = 0;

    // --- Desired position relative to target ---
    if (target && target.alive) {
      const dx = target.pos.x - me.pos.x;
      const dy = target.pos.y - me.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      // Approach / retreat to preferred range.
      const rangeErr = d - p.range;
      const radial = Math.max(-1, Math.min(1, rangeErr / 3)) * (0.4 + p.aggression * 0.6);
      mx += nx * radial;
      my += ny * radial;
      // Strafe around the target.
      mx += -ny * this.strafe * 0.55;
      my += nx * this.strafe * 0.55;
      // Prefer being closer to the centre than the target (push it outward).
      const tr = Math.hypot(target.pos.x, target.pos.y);
      if (r > tr - 1 && r > 2) {
        mx += (-me.pos.x / r) * 0.5;
        my += (-me.pos.y / r) * 0.5;
      }

      // --- Fire ---
      const fb = SPELLS.fireball;
      if (me.cooldowns.fireball <= 0 && d < fb.range * 0.85 && me.tumble <= 0) {
        if (this.fireDelay <= -1) this.fireDelay = p.fireHesitation * rng.range(0.5, 1.5);
        if (this.fireDelay <= 0) {
          const t = d / fb.speed;
          const lead = p.lead * this.skill;
          let ax = target.pos.x + (target.walkVel.x + target.knockVel.x * 0.5) * t * lead;
          let ay = target.pos.y + (target.walkVel.y + target.knockVel.y * 0.5) * t * lead;
          const err = (p.aimError / this.skill) * (rng.signed() + rng.signed()) * 0.5;
          const ang = Math.atan2(ay - me.pos.y, ax - me.pos.x) + err;
          const ad = Math.hypot(ax - me.pos.x, ay - me.pos.y);
          ax = me.pos.x + Math.cos(ang) * ad;
          ay = me.pos.y + Math.sin(ang) * ad;
          o.aimX = ax;
          o.aimY = ay;
          o.cast = 'fireball';
          this.fireDelay = -1;
        }
      }
    } else {
      // Wander toward centre.
      mx -= me.pos.x * 0.1;
      my -= me.pos.y * 0.1;
    }

    // --- Dodge incoming projectiles ---
    this.scanThreats(world, me);
    if (this.dodgeTimer > 0) {
      mx = mx * 0.3 + this.dodgeX * 1.6;
      my = my * 0.3 + this.dodgeY * 1.6;
    }

    // --- Edge / lava avoidance (highest priority) ---
    if (r > safe) {
      const urgency = Math.min(2.5, (r - safe) / 1.5 + 0.6);
      mx += (-me.pos.x / (r || 1)) * urgency;
      my += (-me.pos.y / (r || 1)) * urgency;
    }
    if (me.inLava || (me.tumble > 0 && r + Math.hypot(me.knockVel.x, me.knockVel.y) * 0.45 > world.arena.groundRadius)) {
      // Blink back to safety if we can.
      if (me.cooldowns.blink <= 0 && o.cast === null && rng.next() < 0.25 * this.skill) {
        const back = Math.max(0, Math.min(r - 1, SPELLS.blink.range));
        o.aimX = me.pos.x - (me.pos.x / (r || 1)) * back;
        o.aimY = me.pos.y - (me.pos.y / (r || 1)) * back;
        o.cast = 'blink';
      }
      mx = -me.pos.x;
      my = -me.pos.y;
    }

    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    o.moveX = mx;
    o.moveY = my;
    if (o.cast === null && target) {
      o.aimX = target.pos.x;
      o.aimY = target.pos.y;
    }
    return o;
  }

  private pickTarget(world: World, me: Warlock): number {
    let best = -1;
    let bestScore = -Infinity;
    for (const w of world.warlocks) {
      if (!w.alive || w.id === me.id) continue;
      const d = Math.hypot(w.pos.x - me.pos.x, w.pos.y - me.pos.y);
      const edge = Math.hypot(w.pos.x, w.pos.y) / Math.max(1, world.arena.groundRadius);
      let s = -d * (1.1 - this.p.aggression * 0.4) + edge * 6 + (w.damageTaken / 25) * 1.5;
      if (w.id === this.targetId) s += 2.5; // stickiness
      if (w.id === me.lastHitBy && world.time - me.lastHitTime < 4) s += 4; // revenge
      s += this.rng.range(0, 1.5);
      if (s > bestScore) {
        bestScore = s;
        best = w.id;
      }
    }
    return best;
  }

  private scanThreats(world: World, me: Warlock): void {
    for (const pr of world.projectiles) {
      if (pr.ownerId === me.id || this.seenProj.has(pr.id)) continue;
      const rx = me.pos.x - pr.pos.x;
      const ry = me.pos.y - pr.pos.y;
      const sp = Math.hypot(pr.vel.x, pr.vel.y) || 1;
      const vx = pr.vel.x / sp;
      const vy = pr.vel.y / sp;
      const along = rx * vx + ry * vy;
      if (along <= 0) continue;
      const tti = along / sp;
      if (tti > 0.75) continue;
      const perp = rx * -vy + ry * vx;
      if (Math.abs(perp) > WARLOCK.radius + pr.radius + 0.6) continue;
      this.seenProj.add(pr.id);
      if (this.rng.next() < this.p.dodge * this.skill) {
        const side = perp === 0 ? (this.rng.next() < 0.5 ? -1 : 1) : Math.sign(perp);
        this.dodgeX = -vy * side;
        this.dodgeY = vx * side;
        this.dodgeTimer = 0.32;
      }
    }
    if (this.seenProj.size > 64) this.seenProj.clear();
  }
}
