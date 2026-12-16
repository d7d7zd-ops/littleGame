import { RUNES, WARLOCK } from '../config';
import { METEOR } from '../modifiers';
import type { Rng } from '../rng';
import type { PersonalityId, PlayerInput, Projectile, SpellId, Warlock } from '../types';
import type { World } from '../world';

export interface Personality {
  /** Preferred engagement distance. */
  range: number;
  /** 0..1: how much it presses forward vs. keeping position. */
  aggression: number;
  /** Aim error in radians. */
  aimError: number;
  /** 0..1: fraction of target velocity it leads. */
  lead: number;
  /** 0..1: chance to notice and dodge an incoming projectile. */
  dodge: number;
  /** Seconds between target decisions. */
  reaction: number;
  /** Extra hold on firing after cooldown is ready (seconds). */
  fireHesitation: number;
  /** How strongly runes attract it (0 = only when adjacent). */
  runeGreed: number;
  /** Chance to answer an incoming projectile with a reflect wall. */
  wallSkill: number;
}

export const PERSONALITY_TABLE: Record<PersonalityId, Personality> = {
  // Brawler: closes in with hook + charge, knocks people around point blank.
  aggressive: { range: 5, aggression: 0.95, aimError: 0.12, lead: 0.6, dodge: 0.4, reaction: 0.14, fireHesitation: 0.05, runeGreed: 0.3, wallSkill: 0.15 },
  // Sniper: keeps distance, leads shots, homing missiles, reflects incoming fire.
  sniper: { range: 13, aggression: 0.3, aimError: 0.05, lead: 0.95, dodge: 0.65, reaction: 0.2, fireHesitation: 0.2, runeGreed: 0.4, wallSkill: 0.55 },
  // Rune hunter: grabs every rune it can, then picks fights with the buff up.
  runeHunter: { range: 8.5, aggression: 0.55, aimError: 0.09, lead: 0.8, dodge: 0.55, reaction: 0.17, fireHesitation: 0.12, runeGreed: 1.6, wallSkill: 0.3 },
};

const LOADOUTS: Record<PersonalityId, SpellId[][]> = {
  aggressive: [
    ['fireball', 'hook', 'charge', 'blink'],
    ['fireball', 'charge', 'blink', 'homing'],
  ],
  sniper: [
    ['fireball', 'homing', 'wall', 'blink'],
    ['fireball', 'hook', 'wall', 'blink'],
  ],
  runeHunter: [
    ['fireball', 'blink', 'charge', 'homing'],
    ['fireball', 'blink', 'hook', 'wall'],
  ],
};

export function loadoutFor(p: PersonalityId, rng: Rng): SpellId[] {
  return [...rng.pick(LOADOUTS[p])];
}

const SAFE_MARGIN = 1.6;

/** Utility-style bot: survive lava > answer threats > position (runes / target) > attack. */
export class BotBrain {
  readonly p: Personality;
  private targetId = -1;
  private runeId = -1;
  private thinkTimer = 0;
  private strafe = 1;
  private strafeTimer = 0;
  private fireDelay = 0;
  private dodgeX = 0;
  private dodgeY = 0;
  private dodgeTimer = 0;
  private wallThreat: Projectile | null = null;
  private readonly seenProj = new Set<number>();
  private readonly out: PlayerInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, cast: null };
  private readonly skill: number;

  constructor(personality: PersonalityId, private readonly rng: Rng, skill: [number, number] = [0.75, 1.1]) {
    this.p = PERSONALITY_TABLE[personality];
    this.skill = rng.range(skill[0], skill[1]);
    this.strafe = rng.next() < 0.5 ? -1 : 1;
    this.thinkTimer = rng.range(0, this.p.reaction);
  }

  private ready(world: World, me: Warlock, s: SpellId): boolean {
    return world.canCast(me, s);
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
    const ground = world.arena.groundRadius;
    const safe = world.arena.safeRadius - SAFE_MARGIN;

    if (this.thinkTimer <= 0) {
      this.thinkTimer = p.reaction * rng.range(0.8, 1.4);
      this.targetId = this.pickTarget(world, me);
      this.runeId = this.pickRune(world, me);
    }
    const target = this.targetId >= 0 ? world.warlocks[this.targetId] : undefined;
    if (!target || !target.alive) this.targetId = -1;
    const rune = this.runeId >= 0 ? world.runes.find((x) => x.id === this.runeId) : undefined;
    if (!rune) this.runeId = -1;

    let mx = 0;
    let my = 0;

    // --- Positioning ---
    if (rune) {
      const dx = rune.x - me.pos.x;
      const dy = rune.y - me.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      mx += (dx / d) * 1.2;
      my += (dy / d) * 1.2;
    }
    if (target && target.alive) {
      const dx = target.pos.x - me.pos.x;
      const dy = target.pos.y - me.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      const w = rune ? 0.35 : 1;
      const rangeErr = d - p.range;
      const radial = Math.max(-1, Math.min(1, rangeErr / 3)) * (0.4 + p.aggression * 0.6);
      mx += nx * radial * w;
      my += ny * radial * w;
      mx += -ny * this.strafe * 0.55 * w;
      my += nx * this.strafe * 0.55 * w;
      const tr = Math.hypot(target.pos.x, target.pos.y);
      if (r > tr - 1 && r > 2) {
        mx += (-me.pos.x / r) * 0.5 * w;
        my += (-me.pos.y / r) * 0.5 * w;
      }
      this.chooseAttack(world, me, target, d);
    } else if (!rune) {
      mx -= me.pos.x * 0.1;
      my -= me.pos.y * 0.1;
    }

    // --- Threats: dodge or reflect ---
    this.scanThreats(world, me);
    if (this.wallThreat && this.wallThreat.alive && o.cast === null && this.ready(world, me, 'wall')) {
      o.cast = 'wall';
      o.aimX = this.wallThreat.pos.x;
      o.aimY = this.wallThreat.pos.y;
      this.wallThreat = null;
    }
    if (this.dodgeTimer > 0) {
      mx = mx * 0.3 + this.dodgeX * 1.6;
      my = my * 0.3 + this.dodgeY * 1.6;
    }
    // Step out of meteor warning circles.
    for (const m of world.meteors) {
      const dx = me.pos.x - m.x;
      const dy = me.pos.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d < METEOR.radius + 1.3 && this.rng.next() < 0.5 + this.p.dodge * 0.5) {
        const k = 2.2 * (1 - d / (METEOR.radius + 1.3)) + 0.6;
        mx += (d > 0.01 ? dx / d : 1) * k;
        my += (d > 0.01 ? dy / d : 0) * k;
      }
    }

    // --- Edge / lava avoidance (highest priority) ---
    if (r > safe) {
      const urgency = Math.min(2.5, (r - safe) / 1.5 + 0.6);
      mx += (-me.pos.x / (r || 1)) * urgency;
      my += (-me.pos.y / (r || 1)) * urgency;
    }
    let flying = false;
    if (me.tumble > 0) {
      const stop = world.predictStop(me);
      flying = Math.hypot(stop.x, stop.y) > ground - 0.3;
    }
    if (me.inLava || flying) {
      const inward = { x: -me.pos.x / (r || 1), y: -me.pos.y / (r || 1) };
      if (rng.next() < 0.3 * this.skill) {
        if (this.ready(world, me, 'blink')) {
          const back = Math.max(0, Math.min(r - 1, world.spellStats(me, 'blink').range));
          o.cast = 'blink';
          o.aimX = me.pos.x + inward.x * back;
          o.aimY = me.pos.y + inward.y * back;
        } else if (this.ready(world, me, 'charge')) {
          o.cast = 'charge';
          o.aimX = me.pos.x + inward.x * 5;
          o.aimY = me.pos.y + inward.y * 5;
        }
      }
      mx = inward.x;
      my = inward.y;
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

  /** Pick an offensive spell for this tick (writes into this.out). */
  private chooseAttack(world: World, me: Warlock, target: Warlock, d: number): void {
    const o = this.out;
    const p = this.p;
    const rng = this.rng;
    if (me.tumble > 0) return;
    const tr = Math.hypot(target.pos.x, target.pos.y);
    const ground = world.arena.groundRadius;
    const edgeness = tr / Math.max(1, ground); // 1 = target at the edge

    // Shield charge: close range, and the target sits between me and the lava.
    if (this.ready(world, me, 'charge') && d < 5.5) {
      const dx = (target.pos.x - me.pos.x) / d;
      const dy = (target.pos.y - me.pos.y) / d;
      const cs = world.spellStats(me, 'charge');
      const reach = cs.speed * cs.duration;
      const endR = Math.hypot(me.pos.x + dx * Math.min(reach, d + 1), me.pos.y + dy * Math.min(reach, d + 1));
      const outward = (target.pos.x * dx + target.pos.y * dy) / Math.max(1, tr);
      if (endR < ground - 1 && (outward > 0.2 || edgeness > 0.6) && rng.next() < 0.08 + p.aggression * 0.12) {
        o.cast = 'charge';
        o.aimX = target.pos.x;
        o.aimY = target.pos.y;
        return;
      }
    }

    // Hook: mid range; drag a target off safety into my combo range.
    const hk = world.spellStats(me, 'hook');
    if (this.ready(world, me, 'hook') && d > 5 && d < hk.range * 0.9 && rng.next() < 0.03 + p.aggression * 0.05) {
      this.aimLead(me, target, hk.speed, o);
      o.cast = 'hook';
      return;
    }

    // Homing: long range, especially at tumbling or edge targets.
    if (this.ready(world, me, 'homing') && d > 6 && d < 20 && rng.next() < 0.04 + (target.tumble > 0 ? 0.2 : 0)) {
      o.aimX = target.pos.x;
      o.aimY = target.pos.y;
      o.cast = 'homing';
      return;
    }

    // Fireball.
    const fb = world.spellStats(me, 'fireball');
    if (this.ready(world, me, 'fireball') && d < fb.range * 0.85) {
      if (this.fireDelay <= -1) this.fireDelay = p.fireHesitation * rng.range(0.5, 1.5);
      if (this.fireDelay <= 0) {
        this.aimLead(me, target, fb.speed, o);
        o.cast = 'fireball';
        this.fireDelay = -1;
      }
    }
  }

  private aimLead(me: Warlock, target: Warlock, speed: number, o: PlayerInput): void {
    const d = Math.hypot(target.pos.x - me.pos.x, target.pos.y - me.pos.y);
    const t = d / speed;
    const lead = this.p.lead * this.skill;
    let ax = target.pos.x + (target.walkVel.x + target.knockVel.x * 0.5) * t * lead;
    let ay = target.pos.y + (target.walkVel.y + target.knockVel.y * 0.5) * t * lead;
    const err = (this.p.aimError / this.skill) * (this.rng.signed() + this.rng.signed()) * 0.5;
    const ang = Math.atan2(ay - me.pos.y, ax - me.pos.x) + err;
    const ad = Math.hypot(ax - me.pos.x, ay - me.pos.y);
    ax = me.pos.x + Math.cos(ang) * ad;
    ay = me.pos.y + Math.sin(ang) * ad;
    o.aimX = ax;
    o.aimY = ay;
  }

  private pickRune(world: World, me: Warlock): number {
    let best = -1;
    let bestScore = 0;
    const safe = world.arena.safeRadius - 1;
    for (const r of world.runes) {
      if (Math.hypot(r.x, r.y) > safe) continue;
      const d = Math.hypot(r.x - me.pos.x, r.y - me.pos.y);
      // Heal is worth more when hurt.
      const value = r.kind === 'heal' ? 0.5 + (1 - me.hp / WARLOCK.maxHp) * 1.5 : 1;
      // Is someone else much closer?
      let contested = 0;
      for (const w of world.warlocks) {
        if (!w.alive || w.id === me.id) continue;
        if (Math.hypot(r.x - w.pos.x, r.y - w.pos.y) < d * 0.6) contested = 0.5;
      }
      const score = (value * this.p.runeGreed * (1 - contested)) / (1 + d * 0.12) - (d > 4 && this.p.runeGreed < 0.5 ? 1 : 0);
      if (score > bestScore && (d < RUNES.pickupRadius * 5 || this.p.runeGreed > 0.5)) {
        bestScore = score;
        best = r.id;
      }
    }
    return bestScore > 0.15 ? best : -1;
  }

  private pickTarget(world: World, me: Warlock): number {
    let best = -1;
    let bestScore = -Infinity;
    const grace = world.fightTime < world.humanGrace;
    for (const w of world.warlocks) {
      if (!w.alive || w.id === me.id) continue;
      if (grace && w.isPlayer) continue;
      const d = Math.hypot(w.pos.x - me.pos.x, w.pos.y - me.pos.y);
      const edge = Math.hypot(w.pos.x, w.pos.y) / Math.max(1, world.arena.groundRadius);
      let s = -d * (1.1 - this.p.aggression * 0.4) + edge * 6 + (w.damageTaken / 25) * 1.5;
      if (w.id === this.targetId) s += 2.5;
      if (w.id === me.lastHitBy && world.time - me.lastHitTime < 4) s += 4;
      if (w.buffs.ward > 0) s -= 3;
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
      const homingAtMe = pr.kind === 'homing' && pr.targetId === me.id;
      if (tti > (homingAtMe ? 1.2 : 0.75)) continue;
      const perp = rx * -vy + ry * vx;
      if (!homingAtMe && Math.abs(perp) > WARLOCK.radius + pr.radius + 0.6) continue;
      this.seenProj.add(pr.id);
      const roll = this.rng.next();
      if (tti > 0.3 && roll < this.p.wallSkill * this.skill) {
        this.wallThreat = pr;
      } else if (roll < this.p.dodge * this.skill) {
        const side = perp === 0 ? (this.rng.next() < 0.5 ? -1 : 1) : Math.sign(perp);
        this.dodgeX = -vy * side;
        this.dodgeY = vx * side;
        this.dodgeTimer = homingAtMe ? 0.5 : 0.32;
      }
    }
    if (this.seenProj.size > 64) this.seenProj.clear();
  }
}
