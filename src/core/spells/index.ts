import type { SpellId } from '../types';
import { blink } from './blink';
import { fireball } from './fireball';
import type { SpellDef } from './types';

export const SPELL_REGISTRY: Record<SpellId, SpellDef> = { fireball, blink };
export type { SpellDef };
