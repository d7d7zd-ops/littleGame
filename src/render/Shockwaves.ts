import * as THREE from 'three';

interface Wave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  life: number;
  r0: number;
  r1: number;
  color: THREE.Color;
}

/** Expanding flat additive rings on the ground (pickups, impacts, landings). */
export class Shockwaves {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.RingGeometry(0.82, 1, 40, 1);
  private readonly active: Wave[] = [];
  private readonly pool: Wave[] = [];

  constructor() {
    this.geo.rotateX(-Math.PI / 2);
  }

  spawn(x: number, y: number, z: number, r0: number, r1: number, life: number, color: [number, number, number]): void {
    let w = this.pool.pop();
    if (!w) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.renderOrder = 4;
      w = { mesh, mat, t: 0, life: 1, r0: 1, r1: 2, color: new THREE.Color() };
      this.group.add(mesh);
    }
    w.mesh.visible = true;
    w.mesh.position.set(x, y, z);
    w.t = 0;
    w.life = life;
    w.r0 = r0;
    w.r1 = r1;
    w.color.setRGB(color[0], color[1], color[2]);
    this.active.push(w);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const w = this.active[i]!;
      w.t += dt;
      const k = w.t / w.life;
      if (k >= 1) {
        w.mesh.visible = false;
        this.active.splice(i, 1);
        this.pool.push(w);
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      w.mesh.scale.setScalar(w.r0 + (w.r1 - w.r0) * e);
      w.mat.color.copy(w.color).multiplyScalar(1 - k);
    }
  }
}
