import { SPELLS, WARLOCK } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.homing;
const dir = v2();

/** Homing missile: slow arcane orb that locks onto the enemy nearest the aim point and curves after it. */
export const homing: SpellDef = {
  id: 'homing',
  cooldown: B.cooldown,
  castLock: 0.2,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'homing');
    if (normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y) < 1e-3) {
      dir.x = Math.cos(caster.facing);
      dir.y = Math.sin(caster.facing);
    }
    // Lock: enemy nearest the aim point (within lockRadius), else nearest in front of the caster.
    let target = -1;
    let best = T.lockRadius;
    for (const w of world.warlocks) {
      if (!w.alive || w.id === caster.id) continue;
      const d = Math.hypot(w.pos.x - aimX, w.pos.y - aimY);
      if (d < best) {
        best = d;
        target = w.id;
      }
    }
    if (target < 0) {
      let bestScore = Infinity;
      for (const w of world.warlocks) {
        if (!w.alive || w.id === caster.id) continue;
        const dx = w.pos.x - caster.pos.x;
        const dy = w.pos.y - caster.pos.y;
        const d = Math.hypot(dx, dy) || 1;
        const front = (dx * dir.x + dy * dir.y) / d;
        if (front < 0.2) continue;
        const score = d / front;
        if (score < bestScore) {
          bestScore = score;
          target = w.id;
        }
      }
    }
    const off = WARLOCK.radius + T.radius + 0.05;
    const p = world.spawnProjectile({
      kind: 'homing',
      ownerId: caster.id,
      x: caster.pos.x + dir.x * off,
      y: caster.pos.y + dir.y * off,
      vx: dir.x * T.speed,
      vy: dir.y * T.speed,
      radius: T.radius,
      range: T.speed * T.lifetime,
      damage: T.damage,
      knockback: T.knockback,
    });
    p.targetId = target;
    p.turnRate = T.turnRate;
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'homing', x: caster.pos.x, y: caster.pos.y, dirX: dir.x, dirY: dir.y });
    return true;
  },
};
