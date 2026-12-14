import { SPELLS } from '../config';
import { normInto, v2 } from '../math/vec2';
import type { SpellDef } from './types';

const B = SPELLS.blink;
const dir = v2();

export const blink: SpellDef = {
  id: 'blink',
  cooldown: B.cooldown,
  castLock: 0.1,
  cast(world, caster, aimX, aimY) {
    const T = world.spellStats(caster, 'blink');
    const want = normInto(dir, aimX - caster.pos.x, aimY - caster.pos.y);
    if (want < 0.3) return false;
    const d = Math.min(want, T.range);
    const fromX = caster.pos.x;
    const fromY = caster.pos.y;
    caster.pos.x += dir.x * d;
    caster.pos.y += dir.y * d;
    // Teleport: no interpolation smear, and shed most knockback (escape tool).
    caster.prevPos.x = caster.pos.x;
    caster.prevPos.y = caster.pos.y;
    caster.knockVel.x *= 0.25;
    caster.knockVel.y *= 0.25;
    caster.tumble = Math.min(caster.tumble, 0.05);
    caster.facing = Math.atan2(dir.y, dir.x);
    world.emit({ type: 'cast', t: world.time, id: caster.id, spell: 'blink', x: fromX, y: fromY, dirX: dir.x, dirY: dir.y });
    world.emit({ type: 'blink', t: world.time, id: caster.id, fromX, fromY, toX: caster.pos.x, toY: caster.pos.y });
    return true;
  },
};
