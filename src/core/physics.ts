import { WARLOCK } from './config';
import { clamp } from './math/vec2';
import type { PlayerInput, Warlock } from './types';

/** Integrate one warlock's movement for dt. Walk velocity steers toward intent; knock velocity decays. */
export function integrateWarlock(
  w: Warlock,
  input: PlayerInput | null,
  dt: number,
  inLavaSlow: boolean,
  speedMul = 1,
  chargeSpeed = 0,
  frictionMul = 1,
  accelMul = 1,
): void {
  if (w.chargeTime > 0) {
    // Shield charge: fixed-velocity dash, immune to knockback.
    w.walkVel.x = w.chargeDirX * chargeSpeed;
    w.walkVel.y = w.chargeDirY * chargeSpeed;
    w.knockVel.x = 0;
    w.knockVel.y = 0;
    w.tumble = 0;
    w.pos.x += w.walkVel.x * dt;
    w.pos.y += w.walkVel.y * dt;
    w.chargeTime = Math.max(0, w.chargeTime - dt);
    if (w.chargeTime === 0) {
      w.walkVel.x *= 0.25;
      w.walkVel.y *= 0.25;
    }
    return;
  }
  let mx = input ? input.moveX : 0;
  let my = input ? input.moveY : 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) {
    mx /= ml;
    my /= ml;
  }
  const control = w.tumble > 0 ? WARLOCK.tumbleControl : 1;
  const speed = WARLOCK.moveSpeed * (inLavaSlow ? 0.8 : 1) * speedMul;
  const tx = mx * speed * control;
  const ty = my * speed * control;

  // Steer walk velocity toward target with bounded acceleration.
  const dx = tx - w.walkVel.x;
  const dy = ty - w.walkVel.y;
  const dl = Math.hypot(dx, dy);
  const maxDv = WARLOCK.accel * accelMul * dt * (w.tumble > 0 ? 0.35 : 1);
  if (dl <= maxDv) {
    w.walkVel.x = tx;
    w.walkVel.y = ty;
  } else {
    w.walkVel.x += (dx / dl) * maxDv;
    w.walkVel.y += (dy / dl) * maxDv;
  }

  // Exponential decay of knockback.
  const fr = (w.tumble > 0 ? WARLOCK.tumbleFriction : WARLOCK.friction) * frictionMul;
  const decay = Math.exp(-fr * dt);
  w.knockVel.x *= decay;
  w.knockVel.y *= decay;
  if (Math.abs(w.knockVel.x) + Math.abs(w.knockVel.y) < 0.02) {
    w.knockVel.x = 0;
    w.knockVel.y = 0;
  }

  w.pos.x += (w.walkVel.x + w.knockVel.x) * dt;
  w.pos.y += (w.walkVel.y + w.knockVel.y) * dt;

  if (w.tumble > 0) w.tumble = Math.max(0, w.tumble - dt);

  // Facing: players face the cursor; bots face their movement.
  if (input) {
    const ax = input.aimX - w.pos.x;
    const ay = input.aimY - w.pos.y;
    if (w.isPlayer && ax * ax + ay * ay > 0.04) {
      w.facing = turnToward(w.facing, Math.atan2(ay, ax), 18 * dt);
    } else if (ml > 0.1 && w.tumble <= 0) {
      w.facing = turnToward(w.facing, Math.atan2(my, mx), 10 * dt);
    }
  }
}

export function turnToward(a: number, b: number, maxStep: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + clamp(d, -maxStep, maxStep);
}

/**
 * Circle–circle separation between living warlocks. A tumbling body transfers part of its
 * knockback into whoever it slams into: that is how one fireball can bowl over several warlocks.
 */
export function resolveWarlockCollisions(ws: Warlock[], onSlam: (src: Warlock, dst: Warlock, impulse: number) => void): void {
  const r2 = WARLOCK.radius * 2;
  for (let i = 0; i < ws.length; i++) {
    const a = ws[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < ws.length; j++) {
      const b = ws[j]!;
      if (!b.alive) continue;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2 * r2) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 1;
      const ny = d > 1e-4 ? dy / d : 0;
      const overlap = r2 - d;
      a.pos.x -= nx * overlap * 0.5;
      a.pos.y -= ny * overlap * 0.5;
      b.pos.x += nx * overlap * 0.5;
      b.pos.y += ny * overlap * 0.5;

      // Knock-velocity exchange along the normal (equal mass, partly inelastic).
      const rv = (a.knockVel.x - b.knockVel.x) * nx + (a.knockVel.y - b.knockVel.y) * ny;
      if (rv > 0.5) {
        const aIn = a.knockVel.x * nx + a.knockVel.y * ny;
        const bIn = -(b.knockVel.x * nx + b.knockVel.y * ny);
        const imp = rv * 0.85;
        a.knockVel.x -= nx * imp;
        a.knockVel.y -= ny * imp;
        b.knockVel.x += nx * imp;
        b.knockVel.y += ny * imp;
        if (rv > 4) {
          if (aIn >= bIn) onSlam(a, b, imp);
          else onSlam(b, a, imp);
        }
      }
    }
  }
}
