import * as THREE from 'three';
import type { Projectile, Warlock } from '../core/types';
import type { Particles } from './Particles';

export const FLY_Y = 1.15;
const MAX_LINKS = 600;

interface PView {
  kind: Projectile['kind'];
  look: string;
  group: THREE.Group;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  glow: THREE.Sprite;
  acc: number;
  seen: boolean;
}

interface Look {
  core: THREE.Color;
  shell: THREE.Color;
  glow: THREE.Color;
  trail: [number, number, number];
  trailEnd: [number, number, number];
  coreScale: number;
  glowScale: number;
}

const LOOKS: Record<string, Look> = {
  fireball: {
    core: new THREE.Color(7, 3.2, 0.9), shell: new THREE.Color(3.2, 0.7, 0.08), glow: new THREE.Color(2.6, 0.9, 0.15),
    trail: [6, 2.0, 0.35], trailEnd: [1.0, 0.06, 0.0], coreScale: 0.32, glowScale: 3.0,
  },
  homing: {
    core: new THREE.Color(4.5, 3.0, 7.5), shell: new THREE.Color(1.6, 0.4, 3.6), glow: new THREE.Color(1.5, 0.5, 3.0),
    trail: [2.8, 1.2, 6.5], trailEnd: [0.5, 0.05, 1.2], coreScale: 0.26, glowScale: 2.4,
  },
  // School-tinted fireballs.
  'fireball:gale': {
    core: new THREE.Color(4.5, 7, 6.5), shell: new THREE.Color(0.6, 2.6, 2.2), glow: new THREE.Color(0.6, 2.2, 2.0),
    trail: [2.2, 5.5, 4.8], trailEnd: [0.1, 0.5, 0.5], coreScale: 0.32, glowScale: 3.0,
  },
  'fireball:arcane': {
    core: new THREE.Color(6, 3, 7.5), shell: new THREE.Color(2.6, 0.5, 3.2), glow: new THREE.Color(2.2, 0.6, 2.8),
    trail: [5, 1.6, 6], trailEnd: [0.8, 0.05, 1.0], coreScale: 0.32, glowScale: 3.0,
  },
  'fireball:bulwark': {
    core: new THREE.Color(7.5, 6, 3), shell: new THREE.Color(3.2, 2.2, 0.4), glow: new THREE.Color(2.6, 1.9, 0.4),
    trail: [6, 4.2, 1.2], trailEnd: [1.0, 0.5, 0.0], coreScale: 0.32, glowScale: 3.0,
  },
  hook: {
    core: new THREE.Color(1.2, 1.6, 2.2), shell: new THREE.Color(0.4, 1.4, 2.6), glow: new THREE.Color(0.5, 1.2, 2.2),
    trail: [1.2, 2.6, 4.0], trailEnd: [0.1, 0.3, 0.8], coreScale: 0.3, glowScale: 1.6,
  },
};

/** Pooled projectile visuals per kind, plus instanced chain links for hooks. */
export class ProjectileViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, PView>();
  private readonly pools = new Map<string, PView[]>();
  private readonly coreGeo = new THREE.IcosahedronGeometry(1, 1);
  private readonly hookGeo = new THREE.ConeGeometry(0.55, 1.3, 4);
  private readonly mats = new Map<string, { core: THREE.Material; shell: THREE.Material; glow: THREE.SpriteMaterial }>();
  private readonly links: THREE.InstancedMesh;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(glowTex: THREE.Texture, private readonly particles: Particles) {
    for (const kind of Object.keys(LOOKS)) {
      const L = LOOKS[kind];
      this.mats.set(kind, {
        core: new THREE.MeshBasicMaterial({ color: L.core }),
        shell: new THREE.MeshBasicMaterial({ color: L.shell, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
        glow: new THREE.SpriteMaterial({ map: glowTex, color: L.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
      });
    }
    // Chain links: flattened torus instances.
    const linkGeo = new THREE.TorusGeometry(0.16, 0.05, 4, 8);
    const linkMat = new THREE.MeshStandardMaterial({
      color: 0x8a96a8, metalness: 0.9, roughness: 0.35, emissive: new THREE.Color(0.25, 0.6, 1.0), emissiveIntensity: 0.6, flatShading: true,
    });
    this.links = new THREE.InstancedMesh(linkGeo, linkMat, MAX_LINKS);
    this.links.count = 0;
    this.links.frustumCulled = false;
    this.group.add(this.links);
  }

  private acquire(kind: Projectile['kind'], look: string): PView {
    const v = this.pools.get(look)?.pop();
    if (v) {
      v.group.visible = true;
      return v;
    }
    const m = this.mats.get(look)!;
    const L = LOOKS[look]!;
    const group = new THREE.Group();
    const core = new THREE.Mesh(kind === 'hook' ? this.hookGeo : this.coreGeo, kind === 'hook' ? new THREE.MeshStandardMaterial({ color: 0xb8c4d6, metalness: 1, roughness: 0.25, flatShading: true, emissive: L.shell, emissiveIntensity: 0.6 }) : m.core);
    core.scale.setScalar(kind === 'hook' ? 1 : L.coreScale);
    group.add(core);
    const shell = new THREE.Mesh(this.coreGeo, m.shell);
    shell.scale.setScalar(L.coreScale * 1.7);
    shell.visible = kind !== 'hook';
    group.add(shell);
    const glow = new THREE.Sprite(m.glow);
    glow.scale.setScalar(L.glowScale);
    group.add(glow);
    this.group.add(group);
    return { kind, look, group, core, shell, glow, acc: 0, seen: true };
  }

  sync(projectiles: readonly Projectile[], warlocks: readonly Warlock[], alpha: number, dt: number, time: number): void {
    for (const v of this.views.values()) v.seen = false;
    let linkCount = 0;
    for (const p of projectiles) {
      let v = this.views.get(p.id);
      if (!v) {
        const school = warlocks[p.ownerId]?.school ?? 'pyro';
        const look = p.kind === 'fireball' && school !== 'pyro' ? `fireball:${school}` : p.kind;
        v = this.acquire(p.kind, look);
        this.views.set(p.id, v);
      }
      v.seen = true;
      const L = LOOKS[v.look]!;
      const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
      const z = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
      const sp = Math.hypot(p.vel.x, p.vel.y) || 1;
      const dx = p.vel.x / sp;
      const dz = p.vel.y / sp;
      let y = FLY_Y;
      if (p.kind === 'homing') y += Math.sin(time * 9 + p.id) * 0.12;
      v.group.position.set(x, y, z);

      if (p.kind === 'hook') {
        // Point the barb along velocity.
        v.core.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.v.set(dx, 0, dz));
        v.glow.scale.setScalar(L.glowScale);
        // Chain from the owner's staff to the hook.
        const o = warlocks[p.ownerId];
        if (o) {
          const ox = o.prevPos.x + (o.pos.x - o.prevPos.x) * alpha;
          const oz = o.prevPos.y + (o.pos.y - o.prevPos.y) * alpha;
          const len = Math.hypot(x - ox, z - oz);
          const n = Math.min(MAX_LINKS - linkCount, Math.floor(len / 0.26));
          const ang = Math.atan2(z - oz, x - ox);
          for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const sag = Math.sin(t * Math.PI) * 0.15;
            this.v.set(ox + (x - ox) * t, FLY_Y + 0.05 - sag, oz + (z - oz) * t);
            // Alternate link orientation 90° around the chain axis.
            this.q.setFromEuler(new THREE.Euler(i % 2 === 0 ? 0 : Math.PI / 2, -ang, 0, 'YXZ'));
            this.s.set(1.25, 1, 1);
            this.m4.compose(this.v, this.q, this.s);
            this.links.setMatrixAt(linkCount++, this.m4);
          }
        }
      } else {
        const wob = 1 + Math.sin(time * 40 + p.id) * 0.08;
        v.core.scale.setScalar(L.coreScale * wob);
        v.glow.scale.setScalar(L.glowScale + Math.sin(time * 25 + p.id * 3) * 0.3);
        v.shell.rotation.set(time * 7, time * 5, 0);
        if (p.reflections > 0) v.glow.scale.multiplyScalar(1.25);
        // Trail.
        v.acc += dt * (p.kind === 'fireball' ? 90 : 70);
        const n = Math.floor(v.acc);
        v.acc -= n;
        if (n > 0) {
          if (p.kind === 'homing') {
            // Twin spiral of arcane motes.
            for (let k = 0; k < n; k++) {
              const a = time * 14 + k * Math.PI;
              const ox = -dz * Math.cos(a) * 0.35;
              const oz = dx * Math.cos(a) * 0.35;
              this.particles.emit({
                x: x + ox, y: y + Math.sin(a) * 0.35, z: z + oz, count: 1, speed: 0.3,
                life: [0.35, 0.6], size: [0.3, 0.5], color: L.trail, colorEnd: L.trailEnd, gravity: 0, drag: 2,
              });
            }
          } else {
            this.particles.emit({
              x, y, z, count: n, speed: 2.2, dir: [-dx, 0.15, -dz], cone: 0.55,
              life: [0.18, 0.42], size: [0.45, 0.85], color: L.trail, colorEnd: L.trailEnd, gravity: 1.5, drag: 3, jitter: 0.12,
            });
          }
        }
      }
    }
    this.links.count = linkCount;
    this.links.instanceMatrix.needsUpdate = true;
    for (const [id, v] of this.views) {
      if (!v.seen) {
        v.group.visible = false;
        if (!this.pools.has(v.look)) this.pools.set(v.look, []);
        this.pools.get(v.look)!.push(v);
        this.views.delete(id);
      }
    }
  }

  /** Explosion burst at a projectile end. */
  burst(kind: string, x: number, z: number, big: boolean, projId = -1): void {
    const L = LOOKS[this.views.get(projId)?.look ?? kind] ?? LOOKS.fireball!;
    const c = L.trail;
    this.particles.emit({
      x, y: FLY_Y, z, count: big ? 55 : 28, speed: big ? 9 : 6, spread: 0.7,
      life: [0.25, 0.6], size: [0.5, 1.1], color: [c[0] * 1.3, c[1] * 1.3, c[2] * 1.3], colorEnd: L.trailEnd, gravity: -3, drag: 2.5, jitter: 0.2,
    });
    this.particles.emit({
      x, y: FLY_Y, z, count: big ? 10 : 5, speed: 0.6, life: [0.12, 0.2], size: [3.5, 5.0],
      color: c, colorEnd: L.trailEnd, gravity: 0, jitter: 0.05,
    });
  }
}
