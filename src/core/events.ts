import type { DeathCause, RuneKind, SpellId } from './types';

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
      /** What caused it: a spell or a body slam. */
      cause: SpellId | 'slam' | 'meteor';
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      damage: number;
      impulse: number;
    }
  | {
      /** A knockback strong enough to send the target flying; ringOut = predicted to leave the island. */
      type: 'launch';
      t: number;
      id: number;
      sourceId: number;
      ringOut: boolean;
      impulse: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
    }
  | { type: 'projectileEnd'; t: number; projId: number; kind: string; x: number; y: number; reason: 'hit' | 'expire' | 'clash' | 'blocked' }
  | { type: 'reflect'; t: number; projId: number; wallId: number; x: number; y: number }
  | { type: 'wallSpawn'; t: number; wallId: number; ownerId: number }
  | { type: 'chargeStart'; t: number; id: number }
  | { type: 'chargeEnd'; t: number; id: number }
  | { type: 'runeSpawn'; t: number; runeId: number; kind: RuneKind; x: number; y: number }
  | { type: 'runePickup'; t: number; runeId: number; kind: RuneKind; id: number; x: number; y: number }
  | { type: 'lavaEnter'; t: number; id: number; x: number; y: number }
  | { type: 'lavaExit'; t: number; id: number }
  | { type: 'death'; t: number; id: number; killerId: number; cause: DeathCause; x: number; y: number }
  | { type: 'ringWarn'; t: number; ring: number }
  | { type: 'ringCollapse'; t: number; ring: number }
  | { type: 'meteorWarn'; t: number; meteorId: number; x: number; y: number; impactAt: number }
  | { type: 'meteorImpact'; t: number; meteorId: number; x: number; y: number }
  | { type: 'roundEnd'; t: number; winnerId: number };

export type GameEventType = GameEvent['type'];
