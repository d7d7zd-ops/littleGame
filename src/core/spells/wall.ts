import { SPELLS } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.wall;
const dir = v2();

/** Reflect wall: a barrier in front of the caster that bounces projectiles back. */
export const wall: SpellDef = {
  id: 'wall',
  cooldown: B.cooldown,
  castLock: 0.15,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'wall');
    if (normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y) < 1e-3) {
      dir.x = Math.cos(caster.facing);
      dir.y = Math.sin(caster.facing);
    }
    world.spawnWall(caster.id, caster.pos.x + dir.x * T.offset, caster.pos.y + dir.y * T.offset, dir.x, dir.y, T.length / 2, T.duration);
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'wall', x: caster.pos.x, y: caster.pos.y, dirX: dir.x, dirY: dir.y });
    return true;
  },
};
