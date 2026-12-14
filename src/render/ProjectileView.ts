import * as THREE from 'three';
import type { Projectile } from '../core/types';
import type { Particles } from './Particles';

const FIRE_CORE = new THREE.Color(7, 3.2, 0.9);
const FLY_Y = 1.15;

interface PView {
  group: THREE.Group;
  core: THREE.Mesh;
  glow: THREE.Sprite;
  acc: number;
  seen: boolean;
}

/** Pooled fireball visuals: HDR core + additive glow sprite + ember trail. */
export class ProjectileViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, PView>();
  private readonly pool: PView[] = [];
  private readonly coreGeo = new THREE.IcosahedronGeometry(1, 1);
  private readonly coreMat = new THREE.MeshBasicMaterial({ color: FIRE_CORE });
  private readonly shellMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.2, 0.7, 0.08),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly glowMat: THREE.SpriteMaterial;

  constructor(glowTex: THREE.Texture, private readonly particles: Particles) {
    this.glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(2.6, 0.9, 0.15),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
  }

  private acquire(): PView {
    const v = this.pool.pop();
    if (v) {
      v.group.visible = true;
      return v;
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.coreGeo, this.coreMat);
    core.scale.setScalar(0.32);
    group.add(core);
    const shell = new THREE.Mesh(this.coreGeo, this.shellMat);
    shell.scale.setScalar(0.55);
    shell.name = 'shell';
    group.add(shell);
    const glow = new THREE.Sprite(this.glowMat);
    glow.scale.setScalar(3.2);
    group.add(glow);
    this.group.add(group);
    return { group, core, glow, acc: 0, seen: true };
  }

  sync(projectiles: readonly Projectile[], alpha: number, dt: number, time: number): void {
    for (const v of this.views.values()) v.seen = false;
    for (const p of projectiles) {
      let v = this.views.get(p.id);
      if (!v) {
        v = this.acquire();
        this.views.set(p.id, v);
      }
      v.seen = true;
      const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
      const z = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
      v.group.position.set(x, FLY_Y, z);
      const wob = 1 + Math.sin(time * 40 + p.id) * 0.08;
      v.core.scale.setScalar(0.32 * wob);
      v.glow.scale.setScalar(3.0 + Math.sin(time * 25 + p.id * 3) * 0.35);
      const shell = v.group.getObjectByName('shell');
      if (shell) shell.rotation.set(time * 7, time * 5, 0);
      // Ember trail.
      v.acc += dt * 90;
      const n = Math.floor(v.acc);
      v.acc -= n;
      if (n > 0) {
        const sp = Math.hypot(p.vel.x, p.vel.y) || 1;
        this.particles.emit({
          x, y: FLY_Y, z, count: n, speed: 2.2, dir: [-p.vel.x / sp, 0.15, -p.vel.y / sp], cone: 0.55,
          life: [0.18, 0.42], size: [0.45, 0.85], color: [6, 2.0, 0.35], colorEnd: [1.0, 0.06, 0.0], gravity: 1.5, drag: 3, jitter: 0.12,
        });
      }
    }
    for (const [id, v] of this.views) {
      if (!v.seen) {
        v.group.visible = false;
        this.pool.push(v);
        this.views.delete(id);
      }
    }
  }

  /** Explosion burst at a projectile end. */
  burst(x: number, z: number, big: boolean): void {
    this.particles.emit({
      x, y: FLY_Y, z, count: big ? 55 : 28, speed: big ? 9 : 6, spread: 0.7,
      life: [0.25, 0.6], size: [0.5, 1.1], color: [8, 3.2, 0.7], colorEnd: [1.2, 0.1, 0], gravity: -3, drag: 2.5, jitter: 0.2,
    });
    this.particles.emit({
      x, y: FLY_Y, z, count: big ? 10 : 5, speed: 0.6, life: [0.12, 0.2], size: [3.5, 5.0],
      color: [6, 2.5, 0.6], colorEnd: [2, 0.3, 0], gravity: 0, jitter: 0.05,
    });
  }
}
