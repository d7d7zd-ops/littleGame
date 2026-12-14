import { SPELLS, WARLOCK } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.fireball;
const dir = v2();

export const fireball: SpellDef = {
  id: 'fireball',
  cooldown: B.cooldown,
  castLock: 0.18,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'fireball');
    const l = normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y);
    if (l < 1e-3) {
      dir.x = Math.cos(caster.facing);
      dir.y = Math.sin(caster.facing);
    }
    const spawnOff = WARLOCK.radius + T.radius + 0.05;
    world.spawnProjectile({
      kind: 'fireball',
      ownerId: caster.id,
      x: caster.pos.x + dir.x * spawnOff,
      y: caster.pos.y + dir.y * spawnOff,
      vx: dir.x * T.speed,
      vy: dir.y * T.speed,
      radius: T.radius,
      range: T.range,
      damage: T.damage,
      knockback: T.knockback,
    });
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'fireball', x: caster.pos.x, y: caster.pos.y, dirX: dir.x, dirY: dir.y });
    return true;
  },
};
