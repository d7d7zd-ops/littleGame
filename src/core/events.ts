import type { DeathCause, SpellId } from './types';

/** Events emitted by the simulation for presentation layers (render, audio, UI). */
export type GameEvent =
  | { type: 'roundStart'; t: number }
  | { type: 'cast'; t: number; id: number; spell: SpellId; x: number; y: number; dirX: number; dirY: number }
  | { type: 'blink'; t: number; id: number; fromX: number; fromY: number; toX: number; toY: number }
  | {
      type: 'hit';
      t: number;
      targetId: number;
      sourceId: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      damage: number;
      impulse: number;
    }
  | { type: 'projectileEnd'; t: number; projId: number; x: number; y: number; reason: 'hit' | 'expire' | 'clash' }
  | { type: 'lavaEnter'; t: number; id: number; x: number; y: number }
  | { type: 'lavaExit'; t: number; id: number }
  | { type: 'death'; t: number; id: number; killerId: number; cause: DeathCause; x: number; y: number }
  | { type: 'ringWarn'; t: number; ring: number }
  | { type: 'ringCollapse'; t: number; ring: number }
  | { type: 'roundEnd'; t: number; winnerId: number };

export type GameEventType = GameEvent['type'];
