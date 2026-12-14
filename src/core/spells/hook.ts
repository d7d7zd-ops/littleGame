import { SPELLS, WARLOCK } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.hook;
const dir = v2();

/** Gravity hook: a fast chain that yanks the first warlock it touches toward the caster. */
export const hook: SpellDef = {
  id: 'hook',
  cooldown: B.cooldown,
  castLock: 0.22,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'hook');
    if (normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y) < 1e-3) {
      dir.x = Math.cos(caster.facing);
      dir.y = Math.sin(caster.facing);
    }
    const off = WARLOCK.radius + T.radius + 0.05;
    world.spawnProjectile({
      kind: 'hook',
      ownerId: caster.id,
      x: caster.pos.x + dir.x * off,
      y: caster.pos.y + dir.y * off,
      vx: dir.x * T.speed,
      vy: dir.y * T.speed,
      radius: T.radius,
      range: T.range,
      damage: T.damage,
      knockback: T.pull,
    });
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'hook', x: caster.pos.x, y: caster.pos.y, dirX: dir.x, dirY: dir.y });
    return true;
  },
};
