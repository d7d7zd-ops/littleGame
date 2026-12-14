export interface Vec2 {
  x: number;
  y: number;
}

export const v2 = (x = 0, y = 0): Vec2 => ({ x, y });
export const len = (x: number, y: number): number => Math.hypot(x, y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const dist2 = (a: Vec2, b: Vec2): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Normalise (x, y) into out; returns original length. Zero vectors become (0, 0). */
export function normInto(out: Vec2, x: number, y: number): number {
  const l = Math.hypot(x, y);
  if (l < 1e-9) {
    out.x = 0;
    out.y = 0;
    return 0;
  }
  out.x = x / l;
  out.y = y / l;
  return l;
}
