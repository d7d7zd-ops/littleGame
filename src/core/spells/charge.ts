import { SPELLS } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.charge;
const dir = v2();

/** Shield charge: a short unstoppable dash that blocks projectiles and bowls over the first warlock hit. */
export const charge: SpellDef = {
  id: 'charge',
  cooldown: B.cooldown,
  castLock: B.duration,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'charge');
    if (normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y) < 1e-3) {
      dir.x = Math.cos(caster.facing);
      dir.y = Math.sin(caster.facing);
    }
    caster.chargeTime = T.duration;
    caster.chargeDirX = dir.x;
    caster.chargeDirY = dir.y;
    caster.knockVel.x = 0;
    caster.knockVel.y = 0;
    caster.tumble = 0;
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'charge', x: caster.pos.x, y: caster.pos.y, dirX: dir.x, dirY: dir.y });
    world.emit({ type: 'chargeStart', t: world.time, id: caster.id });
    return true;
  },
};
