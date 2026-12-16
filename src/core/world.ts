import { BotBrain, loadoutFor } from './ai/bot';
import { Arena } from './arena';
import { METEOR, rulesFor, windAngle, type ModifierId, type ModifierRules } from './modifiers';
import { ARENA, DT, LAUNCH_IMPULSE, ROUND, RUNES, SPELLS, WARLOCK } from './config';
import type { GameEvent } from './events';
import { v2 } from './math/vec2';
import { integrateWarlock, resolveWarlockCollisions } from './physics';
import { Rng } from './rng';
import { SPELL_REGISTRY } from './spells';
import { neutralPassive, type Passive, type SchoolId, type SkinId } from './meta';
import { emptyLevels, scaledSpell, type SpellLevels, type SpellStats } from './upgrades';
import {
  emptyInput,
  RUNE_KINDS,
  SPELL_IDS,
  type PersonalityId,
  type PlayerInput,
  type Projectile,
  type Rune,
  type RoundPhase,
  type SpellId,
  type Wall,
  type Warlock,
} from './types';

export interface WorldOptions {
  seed: number;
  /** Total warlocks including the human. */
  count: number;
  /** Id of the human-controlled warlock, or -1 for an all-bot match. */
  humanId: number;
  names?: string[];
  /** Human loadout (defaults to every spell). */
  humanLoadout?: SpellId[];
  /** Match roster: per-slot identity, loadout and upgrades (overrides names/loadouts). */
  roster?: RosterEntry[];
  /** Bot skill range [lo, hi] (scales with player rank). */
  botSkill?: [number, number];
  /** Fight seconds during which bots won't pick the human as a target (new-player grace). */
  humanGrace?: number;
  /** Arena modifier for this round. */
  modifier?: ModifierId;
}

export interface Meteor {
  id: number;
  x: number;
  y: number;
  warnAt: number;
  impactAt: number;
}

export interface RosterEntry {
  name: string;
  colorIndex: number;
  personality: PersonalityId;
  loadout: SpellId[];
  levels: SpellLevels;
  school?: SchoolId;
  skin?: SkinId;
  passive?: Passive;
  startWard?: number;
}

export interface SpawnProjectileArgs {
  kind: Projectile['kind'];
  ownerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  range: number;
  damage: number;
  knockback: number;
}

const BOT_NAMES = [
  'Morwen', 'Vexor', 'Ashka', 'Grimble', 'Sylra', 'Kaltor', 'Nyx', 'Brann', 'Ilsa', 'Zorvek', 'Quill', 'Ember',
  'Thorne', 'Wisp', 'Orla', 'Drevin',
];
const PERSONALITIES: PersonalityId[] = ['aggressive', 'sniper', 'runeHunter'];
/** Credit window: a lava death within this many seconds of a hit counts as a kill for the hitter. */
const KILL_CREDIT_WINDOW = 7;

export class World {
  readonly rng: Rng;
  readonly arena: Arena;
  readonly modifier: ModifierId;
  readonly rules: ModifierRules;
  readonly meteors: Meteor[] = [];
  private nextMeteorAt = METEOR.firstAt;
  private readonly windSeed: number;
  readonly warlocks: Warlock[] = [];
  readonly projectiles: Projectile[] = [];
  readonly walls: Wall[] = [];
  readonly runes: Rune[] = [];
  readonly humanId: number;
  readonly brains = new Map<number, BotBrain>();

  time = 0;
  tick = 0;
  phase: RoundPhase = 'countdown';
  fightStart = ROUND.countdown;
  /** Fight seconds of new-player grace (bots ignore the human as a target). */
  readonly humanGrace: number;
  winnerId = -1;

  private events: GameEvent[] = [];
  private nextId = 1;
  private deathsSoFar = 0;
  private nextRuneAt = RUNES.firstAt;

  constructor(opts: WorldOptions) {
    this.rng = new Rng(opts.seed);
    this.modifier = opts.modifier ?? 'none';
    this.rules = rulesFor(this.modifier, { firstCollapseAt: ARENA.firstCollapseAt, collapseInterval: ARENA.collapseInterval, runeMax: RUNES.maxActive });
    this.arena = new Arena(this.rules.collapseFirstAt, this.rules.collapseInterval);
    this.windSeed = opts.seed >>> 0;
    this.humanId = opts.humanId;
    this.humanGrace = opts.humanGrace ?? 0;
    const names = opts.names ?? shuffle(BOT_NAMES.slice(), this.rng);
    const n = opts.count;
    const angleOff = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = angleOff + (i / n) * Math.PI * 2;
      const r = WARLOCK.spawnRadius + this.rng.range(-0.8, 0.8);
      const isPlayer = i === opts.humanId;
      const entry = opts.roster?.[i];
      const personality = entry?.personality ?? PERSONALITIES[i % PERSONALITIES.length]!;
      const cooldowns = {} as Record<SpellId, number>;
      for (const s of SPELL_IDS) cooldowns[s] = 1 + this.rng.range(0, 1.5);
      cooldowns.fireball = 0.4 + this.rng.range(0, 0.6);
      const w: Warlock = {
        id: i,
        name: entry?.name ?? (isPlayer ? 'You' : names[i % names.length]!),
        colorIndex: entry?.colorIndex ?? i,
        isPlayer,
        personality,
        loadout: entry ? [...entry.loadout] : isPlayer ? (opts.humanLoadout ?? [...SPELL_IDS]) : loadoutFor(personality, this.rng),
        levels: entry ? structuredClone(entry.levels) : emptyLevels(),
        school: entry?.school ?? 'pyro',
        skin: entry?.skin ?? 'apprentice',
        passive: entry?.passive ? { ...entry.passive } : neutralPassive(),
        startWard: entry?.startWard ?? 0,
        pos: v2(Math.cos(a) * r, Math.sin(a) * r),
        prevPos: v2(Math.cos(a) * r, Math.sin(a) * r),
        walkVel: v2(),
        knockVel: v2(),
        facing: a + Math.PI,
        prevFacing: a + Math.PI,
        hp: WARLOCK.maxHp,
        damageTaken: 0,
        alive: true,
        deathTime: 0,
        deathCause: null,
        tumble: 0,
        tumbleMax: 0,
        inLava: false,
        lavaTime: 0,
        lastHitBy: -1,
        lastHitTime: -99,
        cooldowns,
        castLock: 0,
        lastCastTime: -99,
        chargeTime: 0,
        chargeDirX: 1,
        chargeDirY: 0,
        buffs: { haste: 0, power: 0, ward: 0 },
        kills: 0,
        ringOuts: 0,
        damageDealt: 0,
        runesTaken: 0,
        placement: 0,
      };
      this.warlocks.push(w);
      if (!isPlayer) this.brains.set(i, new BotBrain(w.personality, this.rng, opts.botSkill));
    }
  }

  get fightTime(): number {
    return Math.max(0, this.time - this.fightStart);
  }

  get aliveCount(): number {
    let c = 0;
    for (const w of this.warlocks) if (w.alive) c++;
    return c;
  }

  /** Current wind direction (unit vector) or null when calm. */
  wind(): { x: number; y: number; strength: number } | null {
    if (this.rules.wind <= 0) return null;
    const a = windAngle(this.fightTime, this.windSeed);
    return { x: Math.cos(a), y: Math.sin(a), strength: this.rules.wind };
  }

  /** Effective (upgraded) tuning of a spell for this warlock. */
  spellStats<S extends SpellId>(w: Warlock, id: S): SpellStats<S> {
    return scaledSpell(id, w.levels[id]);
  }

  emit(e: GameEvent): void {
    this.events.push(e);
  }

  /** Take all events emitted since the last drain. */
  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  spawnProjectile(a: SpawnProjectileArgs): Projectile {
    const p: Projectile = {
      id: this.nextId++,
      kind: a.kind,
      ownerId: a.ownerId,
      pos: v2(a.x, a.y),
      prevPos: v2(a.x, a.y),
      vel: v2(a.vx, a.vy),
      radius: a.radius,
      traveled: 0,
      range: a.range,
      damage: a.damage,
      knockback: a.knockback,
      alive: true,
      bornTime: this.time,
      targetId: -1,
      turnRate: 0,
      reflections: 0,
    };
    this.projectiles.push(p);
    return p;
  }

  spawnWall(ownerId: number, x: number, y: number, nx: number, ny: number, halfLen: number, duration: number): Wall {
    const w: Wall = { id: this.nextId++, ownerId, x, y, nx, ny, halfLen, born: this.time, expires: this.time + duration };
    this.walls.push(w);
    this.emit({ type: 'wallSpawn', t: this.time, wallId: w.id, ownerId });
    return w;
  }

  /**
   * Damage + knockback. Knockback scales with total damage already taken and with buffs.
   * `cause` identifies the spell for presentation.
   */
  applyHit(
    target: Warlock,
    sourceId: number,
    dirX: number,
    dirY: number,
    damage: number,
    knockback: number,
    cause: SpellId | 'slam' | 'meteor' = 'fireball',
  ): void {
    if (!target.alive) return;
    const src = sourceId >= 0 ? this.warlocks[sourceId] : undefined;
    let kbMul = 1;
    if (src && src.buffs.power > 0 && cause !== 'slam') kbMul *= RUNES.power.knockbackMul;
    kbMul *= target.passive.kbTakenMul * this.rules.kbMul;
    if (target.buffs.ward > 0) {
      kbMul *= RUNES.ward.knockbackMul;
      damage *= RUNES.ward.damageMul;
    }
    target.hp -= damage;
    target.damageTaken += damage;
    const impulse = knockback * kbMul * (1 + target.damageTaken * WARLOCK.knockbackScale);
    target.knockVel.x += dirX * impulse;
    target.knockVel.y += dirY * impulse;
    target.tumble = Math.max(target.tumble, WARLOCK.tumbleBase + impulse * WARLOCK.tumblePerImpulse);
    target.tumbleMax = target.tumble;
    if (sourceId !== target.id && sourceId >= 0) {
      target.lastHitBy = sourceId;
      target.lastHitTime = this.time;
      if (src) src.damageDealt += damage;
    }
    this.emit({ type: 'hit', t: this.time, targetId: target.id, sourceId, cause, x: target.pos.x, y: target.pos.y, dirX, dirY, damage, impulse });
    this.checkLaunch(target, sourceId, impulse);
    if (target.hp <= 0) this.kill(target, 'blast');
  }

  /** Predict where a knocked-back warlock will stop; emits 'launch' for strong hits. */
  predictStop(w: Warlock): { x: number; y: number } {
    const kv = Math.hypot(w.knockVel.x, w.knockVel.y);
    if (kv < 1e-3) return { x: w.pos.x, y: w.pos.y };
    const k1 = WARLOCK.tumbleFriction * this.rules.frictionMul;
    const T = w.tumble;
    const d1 = (kv / k1) * (1 - Math.exp(-k1 * T));
    const v2_ = kv * Math.exp(-k1 * T);
    const d = d1 + v2_ / (WARLOCK.friction * this.rules.frictionMul);
    return { x: w.pos.x + (w.knockVel.x / kv) * d, y: w.pos.y + (w.knockVel.y / kv) * d };
  }

  private checkLaunch(w: Warlock, sourceId: number, impulse: number): void {
    const stop = this.predictStop(w);
    const ringOut = Math.hypot(stop.x, stop.y) > this.arena.groundRadius + WARLOCK.radius * 0.5;
    if (impulse >= LAUNCH_IMPULSE || ringOut) {
      const kv = Math.hypot(w.knockVel.x, w.knockVel.y) || 1;
      this.emit({
        type: 'launch', t: this.time, id: w.id, sourceId, ringOut, impulse,
        x: w.pos.x, y: w.pos.y, dirX: w.knockVel.x / kv, dirY: w.knockVel.y / kv,
      });
    }
  }

  /** Advance the simulation by one fixed step. `inputs` maps warlock id → input (human only). */
  step(inputs: ReadonlyMap<number, PlayerInput> = new Map()): void {
    const dt = DT;
    this.time += dt;
    this.tick++;

    for (const w of this.warlocks) {
      w.prevPos.x = w.pos.x;
      w.prevPos.y = w.pos.y;
      w.prevFacing = w.facing;
    }
    for (const p of this.projectiles) {
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
    }

    if (this.phase === 'countdown' && this.time >= this.fightStart) {
      this.phase = 'fight';
      for (const w of this.warlocks) if (w.startWard > 0) w.buffs.ward = Math.max(w.buffs.ward, w.startWard);
      this.emit({ type: 'roundStart', t: this.time });
    }
    const fighting = this.phase === 'fight';

    // 1. Inputs (human + AI)
    const resolved = new Map<number, PlayerInput>();
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      let input: PlayerInput;
      if (w.isPlayer) input = inputs.get(w.id) ?? emptyInput();
      else input = this.brains.get(w.id)!.think(this, w, dt);
      if (!fighting) input = { ...input, moveX: 0, moveY: 0, cast: null };
      resolved.set(w.id, input);
    }

    // 2. Buff timers + spells
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      w.buffs.haste = Math.max(0, w.buffs.haste - dt);
      w.buffs.power = Math.max(0, w.buffs.power - dt);
      w.buffs.ward = Math.max(0, w.buffs.ward - dt);
      for (const id of SPELL_IDS) w.cooldowns[id] = Math.max(0, w.cooldowns[id] - dt);
      w.castLock = Math.max(0, w.castLock - dt);
      const input = resolved.get(w.id)!;
      const s = input.cast;
      if (s && this.canCast(w, s)) {
        const def = SPELL_REGISTRY[s];
        if (def.cast(this, w, input.aimX, input.aimY)) {
          w.cooldowns[s] = this.spellStats(w, s).cooldown * this.rules.cdMul;
          w.castLock = def.castLock;
          w.lastCastTime = this.time;
        }
      }
    }

    // 3. Movement + charge contacts + collisions
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      const wasCharging = w.chargeTime > 0;
      const speedMul = (w.buffs.haste > 0 ? RUNES.haste.speedMul : 1) * w.passive.speedMul;
      integrateWarlock(
        w,
        resolved.get(w.id)!,
        dt,
        w.inLava,
        speedMul,
        w.chargeTime > 0 ? this.spellStats(w, 'charge').speed : 0,
        this.rules.frictionMul,
        this.rules.accelMul,
      );
      if (wasCharging && w.chargeTime === 0) this.emit({ type: 'chargeEnd', t: this.time, id: w.id });
    }
    const wind = fighting ? this.wind() : null;
    if (wind) {
      for (const w of this.warlocks) {
        if (!w.alive || w.chargeTime > 0) continue;
        w.knockVel.x += wind.x * wind.strength * dt;
        w.knockVel.y += wind.y * wind.strength * dt;
      }
    }
    this.chargeContacts();
    resolveWarlockCollisions(this.warlocks, (src, dst, imp) => {
      // Chain credit: whoever launched the slammer gets credit for the victim.
      const credit = src.lastHitBy >= 0 && this.time - src.lastHitTime < 2 ? src.lastHitBy : src.id;
      dst.tumble = Math.max(dst.tumble, WARLOCK.tumbleBase + imp * WARLOCK.tumblePerImpulse);
      dst.tumbleMax = dst.tumble;
      if (credit !== dst.id) {
        dst.lastHitBy = credit;
        dst.lastHitTime = this.time;
      }
      const dx = dst.pos.x - src.pos.x;
      const dy = dst.pos.y - src.pos.y;
      const dl = Math.hypot(dx, dy) || 1;
      this.emit({
        type: 'hit', t: this.time, targetId: dst.id, sourceId: credit, cause: 'slam',
        x: (src.pos.x + dst.pos.x) / 2, y: (src.pos.y + dst.pos.y) / 2,
        dirX: dx / dl, dirY: dy / dl, damage: 0, impulse: imp,
      });
      this.checkLaunch(dst, credit, imp);
    });

    // 4. Projectiles + walls + meteors
    if (wind) {
      for (const p of this.projectiles) {
        if (p.kind === 'hook') continue;
        p.vel.x += wind.x * wind.strength * 0.9 * dt;
        p.vel.y += wind.y * wind.strength * 0.9 * dt;
      }
    }
    this.stepProjectiles(dt);
    if (fighting && this.rules.meteors) this.stepMeteors();
    for (let i = this.walls.length - 1; i >= 0; i--) if (this.time >= this.walls[i]!.expires) this.walls.splice(i, 1);

    // 5. Runes
    if (fighting) this.stepRunes();

    // 6. Lava
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      const onGround = this.arena.isOnGround(w.pos.x, w.pos.y);
      if (!onGround) {
        if (!w.inLava) {
          w.inLava = true;
          w.lavaTime = 0;
          this.emit({ type: 'lavaEnter', t: this.time, id: w.id, x: w.pos.x, y: w.pos.y });
        }
        w.lavaTime += dt;
        const dmg = WARLOCK.lavaDps * (1 + w.lavaTime * WARLOCK.lavaRampPerSec) * dt * w.passive.lavaMul;
        w.hp -= dmg;
        if (w.hp <= 0) this.kill(w, 'lava');
      } else if (w.inLava) {
        w.inLava = false;
        this.emit({ type: 'lavaExit', t: this.time, id: w.id });
      }
    }

    // 7. Arena
    if (fighting) {
      for (const [kind, ring] of this.arena.update(this.fightTime, this.time)) {
        this.emit({ type: kind === 'warn' ? 'ringWarn' : 'ringCollapse', t: this.time, ring });
      }
      // Runes on collapsed ground sink.
      for (let i = this.runes.length - 1; i >= 0; i--) {
        const r = this.runes[i]!;
        if (!this.arena.isOnGround(r.x, r.y) || this.time - r.born > RUNES.lifetime) this.runes.splice(i, 1);
      }
    }

    // 8. Round end
    if (fighting) {
      const alive = this.aliveCount;
      if (alive <= 1 || this.fightTime >= ROUND.duration) this.endRound();
    }
  }

  canCast(w: Warlock, s: SpellId): boolean {
    if (!w.alive || w.castLock > 0 || w.cooldowns[s] > 0 || w.chargeTime > 0) return false;
    if (!w.loadout.includes(s)) return false;
    // Only escape tools work mid-tumble.
    if (w.tumble > 0 && s !== 'blink' && s !== 'charge') return false;
    return true;
  }

  private chargeContacts(): void {
    const reach = WARLOCK.radius * 2 + SPELLS.charge.reach;
    for (const c of this.warlocks) {
      if (!c.alive || c.chargeTime <= 0) continue;
      const T = this.spellStats(c, 'charge');
      for (const w of this.warlocks) {
        if (w === c || !w.alive) continue;
        const dx = w.pos.x - c.pos.x;
        const dy = w.pos.y - c.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > reach) continue;
        const nx = d > 1e-4 ? dx / d : c.chargeDirX;
        const ny = d > 1e-4 ? dy / d : c.chargeDirY;
        let kx = c.chargeDirX * 0.6 + nx * 0.4;
        let ky = c.chargeDirY * 0.6 + ny * 0.4;
        const kl = Math.hypot(kx, ky) || 1;
        kx /= kl;
        ky /= kl;
        if (w.chargeTime > 0) {
          // Head-on charges cancel out and bounce both.
          w.chargeTime = 0;
          c.chargeTime = 0;
          this.applyHit(w, c.id, nx, ny, T.damage * 0.5, T.knockback * 0.6, 'charge');
          this.applyHit(c, w.id, -nx, -ny, T.damage * 0.5, T.knockback * 0.6, 'charge');
        } else {
          this.applyHit(w, c.id, kx, ky, T.damage, T.knockback, 'charge');
          c.chargeTime = 0;
          c.walkVel.x = -c.chargeDirX * 2;
          c.walkVel.y = -c.chargeDirY * 2;
        }
        this.emit({ type: 'chargeEnd', t: this.time, id: c.id });
        break;
      }
    }
  }

  private stepRunes(): void {
    if (this.fightTime >= this.nextRuneAt) {
      this.nextRuneAt += RUNES.interval * this.rules.runeIntervalMul * this.rng.range(0.8, 1.2);
      if (this.runes.length < this.rules.runeMaxActive) {
        const maxR = Math.max(2, this.arena.safeRadius - 2);
        // Try a few spots away from other runes.
        for (let attempt = 0; attempt < 8; attempt++) {
          const a = this.rng.range(0, Math.PI * 2);
          const r = Math.sqrt(this.rng.next()) * maxR;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (this.runes.some((o) => Math.hypot(o.x - x, o.y - y) < 4)) continue;
          const kind = this.rng.pick(RUNE_KINDS);
          const rune: Rune = { id: this.nextId++, kind, x, y, born: this.time };
          this.runes.push(rune);
          this.emit({ type: 'runeSpawn', t: this.time, runeId: rune.id, kind, x, y });
          break;
        }
      }
    }
    const pr = RUNES.pickupRadius + WARLOCK.radius;
    for (let i = this.runes.length - 1; i >= 0; i--) {
      const r = this.runes[i]!;
      for (const w of this.warlocks) {
        if (!w.alive || w.inLava) continue;
        if (Math.hypot(w.pos.x - r.x, w.pos.y - r.y) > pr) continue;
        this.applyRune(w, r);
        this.runes.splice(i, 1);
        break;
      }
    }
  }

  private stepMeteors(): void {
    if (this.fightTime >= this.nextMeteorAt) {
      this.nextMeteorAt += METEOR.interval * this.rng.range(0.7, 1.3);
      const ground = this.arena.groundRadius;
      let x: number;
      let y: number;
      const living = this.warlocks.filter((w) => w.alive && !w.inLava);
      if (living.length && this.rng.next() < 0.6) {
        // Aim near a mage (they get a warning circle to step out of).
        const t = this.rng.pick(living);
        x = t.pos.x + this.rng.signed() * 2;
        y = t.pos.y + this.rng.signed() * 2;
      } else {
        const a = this.rng.range(0, Math.PI * 2);
        const r = Math.sqrt(this.rng.next()) * Math.max(2, ground - 1);
        x = Math.cos(a) * r;
        y = Math.sin(a) * r;
      }
      const m: Meteor = { id: this.nextId++, x, y, warnAt: this.time, impactAt: this.time + METEOR.warn };
      this.meteors.push(m);
      this.emit({ type: 'meteorWarn', t: this.time, meteorId: m.id, x, y, impactAt: m.impactAt });
    }
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i]!;
      if (this.time < m.impactAt) continue;
      this.meteors.splice(i, 1);
      const reach = METEOR.radius + WARLOCK.radius;
      for (const w of this.warlocks) {
        if (!w.alive) continue;
        const dx = w.pos.x - m.x;
        const dy = w.pos.y - m.y;
        const d = Math.hypot(dx, dy);
        if (d > reach) continue;
        const falloff = 1 - (d / reach) * 0.5;
        let nx = dx / (d || 1);
        let ny = dy / (d || 1);
        if (d < 0.05) {
          const a = this.rng.range(0, Math.PI * 2);
          nx = Math.cos(a);
          ny = Math.sin(a);
        }
        this.applyHit(w, -1, nx, ny, METEOR.damage * falloff, METEOR.knockback * falloff, 'meteor');
      }
      this.emit({ type: 'meteorImpact', t: this.time, meteorId: m.id, x: m.x, y: m.y });
    }
  }

  private applyRune(w: Warlock, r: Rune): void {
    w.runesTaken++;
    switch (r.kind) {
      case 'haste':
        w.buffs.haste = RUNES.haste.duration * w.passive.buffMul;
        break;
      case 'power':
        w.buffs.power = RUNES.power.duration * w.passive.buffMul;
        break;
      case 'ward':
        w.buffs.ward = RUNES.ward.duration * w.passive.buffMul;
        break;
      case 'heal':
        w.hp = Math.min(WARLOCK.maxHp, w.hp + RUNES.heal.hp);
        w.damageTaken = Math.max(0, w.damageTaken - RUNES.heal.damageTakenReduce);
        break;
    }
    this.emit({ type: 'runePickup', t: this.time, runeId: r.id, kind: r.kind, id: w.id, x: r.x, y: r.y });
  }

  private stepProjectiles(dt: number): void {
    const ps = this.projectiles;
    for (const p of ps) {
      if (!p.alive) continue;
      const owner = this.warlocks[p.ownerId];
      if (p.kind === 'hook' && (!owner || !owner.alive)) {
        this.endProjectile(p, 'expire');
        continue;
      }
      if (p.kind === 'homing') this.steerHoming(p, dt);
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.traveled += Math.hypot(p.vel.x, p.vel.y) * dt;
      if (p.traveled >= p.range) {
        this.endProjectile(p, 'expire');
        continue;
      }
      if (this.reflectOffWalls(p)) continue;
      for (const w of this.warlocks) {
        if (!w.alive || w.id === p.ownerId) continue;
        const rr = p.radius + WARLOCK.radius;
        const dx = w.pos.x - p.pos.x;
        const dy = w.pos.y - p.pos.y;
        if (dx * dx + dy * dy > rr * rr) continue;
        if (w.chargeTime > 0) {
          this.endProjectile(p, 'blocked');
          break;
        }
        if (p.kind === 'hook') {
          // Yank toward the caster.
          const o = this.warlocks[p.ownerId]!;
          const ox = o.pos.x - w.pos.x;
          const oy = o.pos.y - w.pos.y;
          const ol = Math.hypot(ox, oy) || 1;
          this.applyHit(w, p.ownerId, ox / ol, oy / ol, p.damage, p.knockback, 'hook');
        } else {
          const sp = Math.hypot(p.vel.x, p.vel.y) || 1;
          this.applyHit(w, p.ownerId, p.vel.x / sp, p.vel.y / sp, p.damage, p.knockback, p.kind);
        }
        this.endProjectile(p, 'hit');
        break;
      }
    }
    // Projectile clashes: opposing fireballs / missiles annihilate (hooks pass through).
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i]!;
      if (!a.alive || a.kind === 'hook') continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j]!;
        if (!b.alive || b.kind === 'hook' || b.ownerId === a.ownerId) continue;
        const rr = a.radius + b.radius;
        const dx = a.pos.x - b.pos.x;
        const dy = a.pos.y - b.pos.y;
        if (dx * dx + dy * dy <= rr * rr) {
          this.endProjectile(a, 'clash');
          this.endProjectile(b, 'clash');
          break;
        }
      }
    }
    let k = 0;
    for (const p of ps) if (p.alive) ps[k++] = p;
    ps.length = k;
  }

  private steerHoming(p: Projectile, dt: number): void {
    const t = p.targetId >= 0 ? this.warlocks[p.targetId] : undefined;
    if (!t || !t.alive) return;
    const want = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
    const cur = Math.atan2(p.vel.y, p.vel.x);
    let d = want - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const step = Math.max(-p.turnRate * dt, Math.min(p.turnRate * dt, d));
    const sp = Math.hypot(p.vel.x, p.vel.y);
    p.vel.x = Math.cos(cur + step) * sp;
    p.vel.y = Math.sin(cur + step) * sp;
  }

  /** Bounce a projectile off any wall it crossed this step. Returns true if the projectile ended. */
  private reflectOffWalls(p: Projectile): boolean {
    for (const w of this.walls) {
      if (w.ownerId === p.ownerId && p.reflections === 0) continue; // own shots pass through own wall
      const d0 = (p.prevPos.x - w.x) * w.nx + (p.prevPos.y - w.y) * w.ny;
      const d1 = (p.pos.x - w.x) * w.nx + (p.pos.y - w.y) * w.ny;
      const crossed = (d0 > 0) !== (d1 > 0) || Math.abs(d1) < p.radius;
      if (!crossed) continue;
      const vn = p.vel.x * w.nx + p.vel.y * w.ny;
      const approaching = d0 > 0 ? vn < 0 : vn > 0;
      if (!approaching) continue;
      // Tangent coordinate along the wall.
      const tx = -w.ny;
      const ty = w.nx;
      const along = (p.pos.x - w.x) * tx + (p.pos.y - w.y) * ty;
      if (Math.abs(along) > w.halfLen + p.radius) continue;
      if (p.kind === 'hook') {
        this.endProjectile(p, 'blocked');
        return true;
      }
      p.vel.x -= 2 * vn * w.nx;
      p.vel.y -= 2 * vn * w.ny;
      const side = d0 > 0 ? 1 : -1;
      const push = side * (p.radius + 0.05) - d1;
      p.pos.x += w.nx * push;
      p.pos.y += w.ny * push;
      p.ownerId = w.ownerId;
      p.reflections++;
      p.traveled = Math.max(0, p.traveled - 6); // reflected shots get a little extra range
      if (p.kind === 'homing') p.targetId = this.nearestEnemy(w.ownerId, p.pos.x, p.pos.y);
      this.emit({ type: 'reflect', t: this.time, projId: p.id, wallId: w.id, x: p.pos.x, y: p.pos.y });
      return false;
    }
    return false;
  }

  nearestEnemy(ofId: number, x: number, y: number): number {
    let best = -1;
    let bd = Infinity;
    for (const w of this.warlocks) {
      if (!w.alive || w.id === ofId) continue;
      const d = Math.hypot(w.pos.x - x, w.pos.y - y);
      if (d < bd) {
        bd = d;
        best = w.id;
      }
    }
    return best;
  }

  private endProjectile(p: Projectile, reason: 'hit' | 'expire' | 'clash' | 'blocked'): void {
    p.alive = false;
    this.emit({ type: 'projectileEnd', t: this.time, projId: p.id, kind: p.kind, x: p.pos.x, y: p.pos.y, reason });
  }

  private kill(w: Warlock, cause: 'lava' | 'blast'): void {
    if (!w.alive) return;
    w.alive = false;
    w.hp = 0;
    w.chargeTime = 0;
    w.deathTime = this.time;
    w.deathCause = cause;
    this.deathsSoFar++;
    w.placement = this.warlocks.length - this.deathsSoFar + 1;
    const killerId = w.lastHitBy >= 0 && this.time - w.lastHitTime < KILL_CREDIT_WINDOW ? w.lastHitBy : -1;
    if (killerId >= 0) {
      this.warlocks[killerId]!.kills++;
      if (cause === 'lava') this.warlocks[killerId]!.ringOuts++;
    }
    this.emit({ type: 'death', t: this.time, id: w.id, killerId, cause, x: w.pos.x, y: w.pos.y });
  }

  private endRound(): void {
    this.phase = 'over';
    const alive = this.warlocks.filter((w) => w.alive).sort((a, b) => b.hp - a.hp);
    alive.forEach((w, i) => (w.placement = i + 1));
    this.winnerId = alive[0]?.id ?? -1;
    this.emit({ type: 'roundEnd', t: this.time, winnerId: this.winnerId });
  }
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}
