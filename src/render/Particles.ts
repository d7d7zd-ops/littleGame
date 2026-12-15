import * as THREE from 'three';

export interface EmitOpts {
  x: number;
  y: number;
  z: number;
  count: number;
  /** Base speed and random spread. */
  speed: number;
  spread?: number;
  /** Bias direction (normalised internally); undefined = spherical. */
  dir?: [number, number, number];
  /** 0 = only along dir, 1 = fully random. */
  cone?: number;
  life: [number, number];
  size: [number, number];
  /** HDR start colour and end colour (linear). */
  color: [number, number, number];
  colorEnd?: [number, number, number];
  gravity?: number;
  drag?: number;
  /** Positional jitter radius. */
  jitter?: number;
}

const vert = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
varying vec4 vColor;
uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const frag = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a *= a;
  if (vColor.a * a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
}
`;

/** Pooled additive point particles, CPU simulated. One draw call. */
export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly col: Float32Array;
  private readonly c0: Float32Array;
  private readonly c1: Float32Array;
  private readonly size: Float32Array;
  private readonly s0: Float32Array;
  private readonly s1: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private cursor = 0;
  /** Fraction of requested particles actually emitted (quality tiers). */
  budget = 1;
  private readonly geo: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;

  constructor(max = 4000) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  setViewportHeight(px: number): void {
    this.material.uniforms.uScale!.value = px * 0.9;
  }

  emit(o: EmitOpts): void {
    const spread = o.spread ?? 0.5;
    const cone = o.cone ?? 1;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    if (o.dir) {
      const l = Math.hypot(o.dir[0], o.dir[1], o.dir[2]) || 1;
      dx = o.dir[0] / l;
      dy = o.dir[1] / l;
      dz = o.dir[2] / l;
    }
    const ce = o.colorEnd ?? [o.color[0] * 0.3, o.color[1] * 0.1, o.color[2] * 0.05];
    const j = o.jitter ?? 0;
    const count = o.count > 1 ? Math.max(1, Math.round(o.count * this.budget)) : this.budget >= 1 || Math.random() < this.budget ? 1 : 0;
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      // Random unit vector.
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      let rx = s * Math.cos(th);
      let ry = u;
      let rz = s * Math.sin(th);
      if (o.dir) {
        rx = dx * (1 - cone) + rx * cone;
        ry = dy * (1 - cone) + ry * cone;
        rz = dz * (1 - cone) + rz * cone;
        const l = Math.hypot(rx, ry, rz) || 1;
        rx /= l;
        ry /= l;
        rz /= l;
      }
      const sp = o.speed * (1 - spread + Math.random() * spread * 2);
      this.pos[i * 3] = o.x + (Math.random() * 2 - 1) * j;
      this.pos[i * 3 + 1] = o.y + (Math.random() * 2 - 1) * j * 0.5;
      this.pos[i * 3 + 2] = o.z + (Math.random() * 2 - 1) * j;
      this.vel[i * 3] = rx * sp;
      this.vel[i * 3 + 1] = ry * sp;
      this.vel[i * 3 + 2] = rz * sp;
      const lf = o.life[0] + Math.random() * (o.life[1] - o.life[0]);
      this.life[i] = lf;
      this.maxLife[i] = lf;
      const sz = o.size[0] + Math.random() * (o.size[1] - o.size[0]);
      this.s0[i] = sz;
      this.s1[i] = sz * 0.2;
      this.c0[i * 3] = o.color[0];
      this.c0[i * 3 + 1] = o.color[1];
      this.c0[i * 3 + 2] = o.color[2];
      this.c1[i * 3] = ce[0];
      this.c1[i * 3 + 1] = ce[1];
      this.c1[i * 3 + 2] = ce[2];
      this.grav[i] = o.gravity ?? -6;
      this.drag[i] = o.drag ?? 1.5;
    }
  }

  update(dt: number): void {
    const p = this.pos;
    const v = this.vel;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i]! <= 0) continue;
      const l = (this.life[i]! -= dt);
      if (l <= 0) {
        p[i * 3 + 1] = -9999;
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      const k = Math.exp(-this.drag[i]! * dt);
      v[i * 3] = v[i * 3]! * k;
      v[i * 3 + 1] = v[i * 3 + 1]! * k + this.grav[i]! * dt;
      v[i * 3 + 2] = v[i * 3 + 2]! * k;
      p[i * 3] = p[i * 3]! + v[i * 3]! * dt;
      p[i * 3 + 1] = p[i * 3 + 1]! + v[i * 3 + 1]! * dt;
      p[i * 3 + 2] = p[i * 3 + 2]! + v[i * 3 + 2]! * dt;
      const t = 1 - l / this.maxLife[i]!; // 0 → 1
      this.size[i] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * t;
      this.col[i * 4] = this.c0[i * 3]! + (this.c1[i * 3]! - this.c0[i * 3]!) * t;
      this.col[i * 4 + 1] = this.c0[i * 3 + 1]! + (this.c1[i * 3 + 1]! - this.c0[i * 3 + 1]!) * t;
      this.col[i * 4 + 2] = this.c0[i * 3 + 2]! + (this.c1[i * 3 + 2]! - this.c0[i * 3 + 2]!) * t;
      this.col[i * 4 + 3] = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
    }
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.aColor!.needsUpdate = true;
    this.geo.attributes.aSize!.needsUpdate = true;
  }
}
