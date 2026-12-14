import type { SpellId } from '../types';
import { blink } from './blink';
import { charge } from './charge';
import { fireball } from './fireball';
import { homing } from './homing';
import { hook } from './hook';
import type { SpellDef } from './types';
import { wall } from './wall';

export const SPELL_REGISTRY: Record<SpellId, SpellDef> = { fireball, blink, hook, charge, wall, homing };
export type { SpellDef };
