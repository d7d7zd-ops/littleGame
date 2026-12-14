import { BotBrain } from './ai/bot';
import { Arena } from './arena';
import { DT, ROUND, WARLOCK } from './config';
import type { GameEvent } from './events';
import { v2 } from './math/vec2';
import { integrateWarlock, resolveWarlockCollisions } from './physics';
import { Rng } from './rng';
import { SPELL_REGISTRY } from './spells';
import { emptyInput, SPELL_IDS, type PersonalityId, type PlayerInput, type Projectile, type RoundPhase, type Warlock } from './types';

export interface WorldOptions {
  seed: number;
  /** Total warlocks including the human. */
  count: number;
  /** Id of the human-controlled warlock, or -1 for an all-bot match. */
  humanId: number;
  names?: string[];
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
const PERSONALITIES: PersonalityId[] = ['aggressive', 'sniper', 'opportunist'];
/** Credit window: a lava death within this many seconds of a hit counts as a kill for the hitter. */
const KILL_CREDIT_WINDOW = 7;

export class World {
  readonly rng: Rng;
  readonly arena = new Arena();
  readonly warlocks: Warlock[] = [];
  readonly projectiles: Projectile[] = [];
  readonly humanId: number;
  readonly brains = new Map<number, BotBrain>();

  time = 0;
  tick = 0;
  phase: RoundPhase = 'countdown';
  fightStart = ROUND.countdown;
  winnerId = -1;

  private events: GameEvent[] = [];
  private nextProjId = 1;
  private deathsSoFar = 0;

  constructor(opts: WorldOptions) {
    this.rng = new Rng(opts.seed);
    this.humanId = opts.humanId;
    const names = opts.names ?? shuffle(BOT_NAMES.slice(), this.rng);
    const n = opts.count;
    const angleOff = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = angleOff + (i / n) * Math.PI * 2;
      const r = WARLOCK.spawnRadius + this.rng.range(-0.8, 0.8);
      const isPlayer = i === opts.humanId;
      const w: Warlock = {
        id: i,
        name: isPlayer ? 'You' : names[i % names.length]!,
        colorIndex: i,
        isPlayer,
        personality: PERSONALITIES[i % PERSONALITIES.length]!,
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
        cooldowns: { fireball: 0.4 + this.rng.range(0, 0.6), blink: 1.5 },
        castLock: 0,
        lastCastTime: -99,
        kills: 0,
        damageDealt: 0,
        placement: 0,
      };
      this.warlocks.push(w);
      if (!isPlayer) this.brains.set(i, new BotBrain(w.personality, this.rng));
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
      id: this.nextProjId++,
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
    };
    this.projectiles.push(p);
    return p;
  }

  /** Damage + knockback. Knockback scales with total damage already taken. */
  applyHit(target: Warlock, sourceId: number, dirX: number, dirY: number, damage: number, knockback: number): void {
    if (!target.alive) return;
    target.hp -= damage;
    target.damageTaken += damage;
    const impulse = knockback * (1 + target.damageTaken * WARLOCK.knockbackScale);
    target.knockVel.x += dirX * impulse;
    target.knockVel.y += dirY * impulse;
    target.tumble = Math.max(target.tumble, WARLOCK.tumbleBase + impulse * WARLOCK.tumblePerImpulse);
    target.tumbleMax = target.tumble;
    if (sourceId !== target.id && sourceId >= 0) {
      target.lastHitBy = sourceId;
      target.lastHitTime = this.time;
      const src = this.warlocks[sourceId];
      if (src) src.damageDealt += damage;
    }
    this.emit({ type: 'hit', t: this.time, targetId: target.id, sourceId, x: target.pos.x, y: target.pos.y, dirX, dirY, damage, impulse });
    if (target.hp <= 0) this.kill(target, 'blast');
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
      if (!fighting) {
        input = { ...input, moveX: 0, moveY: 0, cast: null };
      }
      resolved.set(w.id, input);
    }

    // 2. Spells
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      for (const id of SPELL_IDS) w.cooldowns[id] = Math.max(0, w.cooldowns[id] - dt);
      w.castLock = Math.max(0, w.castLock - dt);
      const input = resolved.get(w.id)!;
      if (input.cast && w.castLock <= 0 && w.cooldowns[input.cast] <= 0 && (w.tumble <= 0 || input.cast === 'blink')) {
        const def = SPELL_REGISTRY[input.cast];
        if (def.cast(this, w, input.aimX, input.aimY)) {
          w.cooldowns[input.cast] = def.cooldown;
          w.castLock = def.castLock;
          w.lastCastTime = this.time;
        }
      }
    }

    // 3. Movement + collisions
    for (const w of this.warlocks) {
      if (!w.alive) continue;
      integrateWarlock(w, resolved.get(w.id)!, dt, w.inLava);
    }
    resolveWarlockCollisions(this.warlocks, (src, dst, imp) => {
      dst.tumble = Math.max(dst.tumble, WARLOCK.tumbleBase + imp * WARLOCK.tumblePerImpulse);
      dst.tumbleMax = dst.tumble;
      // Chain credit: whoever launched the slammer gets credit for the victim.
      const credit = src.lastHitBy >= 0 && this.time - src.lastHitTime < 2 ? src.lastHitBy : src.id;
      if (credit !== dst.id) {
        dst.lastHitBy = credit;
        dst.lastHitTime = this.time;
      }
      this.emit({
        type: 'hit', t: this.time, targetId: dst.id, sourceId: credit,
        x: (src.pos.x + dst.pos.x) / 2, y: (src.pos.y + dst.pos.y) / 2,
        dirX: dst.pos.x - src.pos.x, dirY: dst.pos.y - src.pos.y, damage: 0, impulse: imp,
      });
    });

    // 4. Projectiles
    this.stepProjectiles(dt);

    // 5. Lava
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
        const dmg = WARLOCK.lavaDps * (1 + w.lavaTime * WARLOCK.lavaRampPerSec) * dt;
        w.hp -= dmg;
        if (w.hp <= 0) this.kill(w, 'lava');
      } else if (w.inLava) {
        w.inLava = false;
        this.emit({ type: 'lavaExit', t: this.time, id: w.id });
      }
    }

    // 6. Arena
    if (fighting) {
      for (const [kind, ring] of this.arena.update(this.fightTime, this.time)) {
        this.emit({ type: kind === 'warn' ? 'ringWarn' : 'ringCollapse', t: this.time, ring });
      }
    }

    // 7. Round end
    if (fighting) {
      const alive = this.aliveCount;
      if (alive <= 1 || this.fightTime >= ROUND.duration) this.endRound();
    }
  }

  private stepProjectiles(dt: number): void {
    const ps = this.projectiles;
    for (const p of ps) {
      if (!p.alive) continue;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.traveled += Math.hypot(p.vel.x, p.vel.y) * dt;
      if (p.traveled >= p.range) {
        this.endProjectile(p, 'expire');
        continue;
      }
      for (const w of this.warlocks) {
        if (!w.alive || w.id === p.ownerId) continue;
        const rr = p.radius + WARLOCK.radius;
        const dx = w.pos.x - p.pos.x;
        const dy = w.pos.y - p.pos.y;
        if (dx * dx + dy * dy <= rr * rr) {
          const sp = Math.hypot(p.vel.x, p.vel.y) || 1;
          this.applyHit(w, p.ownerId, p.vel.x / sp, p.vel.y / sp, p.damage, p.knockback);
          this.endProjectile(p, 'hit');
          break;
        }
      }
    }
    // Projectile clashes: opposing fireballs annihilate.
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j]!;
        if (!b.alive || b.ownerId === a.ownerId) continue;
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
    // Compact.
    let k = 0;
    for (const p of ps) if (p.alive) ps[k++] = p;
    ps.length = k;
  }

  private endProjectile(p: Projectile, reason: 'hit' | 'expire' | 'clash'): void {
    p.alive = false;
    this.emit({ type: 'projectileEnd', t: this.time, projId: p.id, x: p.pos.x, y: p.pos.y, reason });
  }

  private kill(w: Warlock, cause: 'lava' | 'blast'): void {
    if (!w.alive) return;
    w.alive = false;
    w.hp = 0;
    w.deathTime = this.time;
    w.deathCause = cause;
    this.deathsSoFar++;
    w.placement = this.warlocks.length - this.deathsSoFar + 1;
    const killerId = w.lastHitBy >= 0 && this.time - w.lastHitTime < KILL_CREDIT_WINDOW ? w.lastHitBy : -1;
    if (killerId >= 0) this.warlocks[killerId]!.kills++;
    this.emit({ type: 'death', t: this.time, id: w.id, killerId, cause, x: w.pos.x, y: w.pos.y });
  }

  private endRound(): void {
    this.phase = 'over';
    // Survivors ranked by hp.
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
