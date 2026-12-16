import * as THREE from 'three';
import { METEOR } from '../core/modifiers';
import type { Meteor } from '../core/world';
import type { Particles } from './Particles';

const FALL_TIME = 0.6;

interface MView {
  group: THREE.Group;
  ring: THREE.Mesh;
  fill: THREE.Mesh;
  rock: THREE.Mesh;
  seen: boolean;
}

/** Meteor strikes: pulsing red warning circle that fills up, then a burning rock falls in. */
export class MeteorViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, MView>();
  private readonly ringGeo = new THREE.RingGeometry(0.9, 1, 48);
  private readonly fillGeo = new THREE.CircleGeometry(1, 48);
  private readonly rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
  private readonly ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.2, 0.35, 0.15), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  private readonly fillMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.4, 0.12, 0.04), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  private readonly rockMat = new THREE.MeshStandardMaterial({
    color: 0x2a1a14, roughness: 0.9, flatShading: true, emissive: new THREE.Color(2.2, 0.6, 0.1), emissiveIntensity: 0.8,
  });
  private time = 0;

  constructor(private readonly particles: Particles) {
    this.ringGeo.rotateX(-Math.PI / 2);
    this.fillGeo.rotateX(-Math.PI / 2);
  }

  sync(meteors: readonly Meteor[], worldTime: number, dt: number): void {
    this.time += dt;
    for (const v of this.views.values()) v.seen = false;
    for (const m of meteors) {
      let v = this.views.get(m.id);
      if (!v) {
        v = this.make(m);
        this.views.set(m.id, v);
      }
      v.seen = true;
      const total = m.impactAt - m.warnAt;
      const k = Math.min(1, Math.max(0, (worldTime - m.warnAt) / total)); // 0 → 1 until impact
      const pulse = 0.75 + 0.25 * Math.sin(this.time * (10 + k * 20));
      v.ring.scale.setScalar(METEOR.radius);
      (v.ring.material as THREE.MeshBasicMaterial).opacity = pulse;
      v.fill.scale.setScalar(METEOR.radius * Math.max(0.05, k));
      // Rock: falls in on a diagonal during the last FALL_TIME seconds.
      const left = m.impactAt - worldTime;
      if (left <= FALL_TIME) {
        const f = 1 - left / FALL_TIME; // 0 → 1
        v.rock.visible = true;
        v.rock.position.set(m.x + (1 - f) * 9, 0.6 + (1 - f) * 28, m.y - (1 - f) * 7);
        v.rock.rotation.set(this.time * 6, this.time * 4, 0);
        this.particles.emit({
          x: v.rock.position.x, y: v.rock.position.y, z: v.rock.position.z, count: 6, speed: 2, life: [0.3, 0.7],
          size: [0.8, 1.5], color: [7, 2.4, 0.4], colorEnd: [0.6, 0.1, 0.05], gravity: 2, drag: 2, jitter: 0.4,
        });
      } else v.rock.visible = false;
    }
    for (const [id, v] of this.views) {
      if (v.seen) continue;
      this.group.remove(v.group);
      (v.ring.material as THREE.Material).dispose();
      this.views.delete(id);
    }
  }

  private make(m: Meteor): MView {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat.clone());
    ring.position.set(m.x, 0.08, m.y);
    ring.renderOrder = 6;
    const fill = new THREE.Mesh(this.fillGeo, this.fillMat);
    fill.position.set(m.x, 0.07, m.y);
    fill.renderOrder = 6;
    const rock = new THREE.Mesh(this.rockGeo, this.rockMat);
    rock.castShadow = true;
    rock.visible = false;
    g.add(ring, fill, rock);
    this.group.add(g);
    return { group: g, ring, fill, rock, seen: true };
  }
}
