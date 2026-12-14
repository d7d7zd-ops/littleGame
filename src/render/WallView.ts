import * as THREE from 'three';
import type { Wall } from '../core/types';
import { teamColor } from './palette';

const HEIGHT = 2.8;

const vert = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vView = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAlpha;
uniform float uHitU;
uniform float uHitAge;
uniform float uLen;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;

float hexDist(vec2 p) {
  p = abs(p);
  return max(dot(p, normalize(vec2(1.0, 1.732))), p.x);
}
vec2 hexCell(vec2 p) {
  vec2 r = vec2(1.0, 1.732);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  return dot(a, a) < dot(b, b) ? a : b;
}

void main() {
  vec2 p = vec2(vUv.x * uLen, vUv.y * ${HEIGHT.toFixed(1)}) * 2.2;
  vec2 c = hexCell(p);
  float edge = smoothstep(0.42, 0.5, hexDist(c));
  // Borders: fade top, bright base and sides.
  float side = smoothstep(0.06, 0.0, min(vUv.x, 1.0 - vUv.x));
  float base = smoothstep(0.12, 0.0, vUv.y);
  float top = smoothstep(1.0, 0.55, vUv.y);
  float scan = 0.5 + 0.5 * sin(vUv.y * 40.0 - uTime * 6.0);
  float rim = pow(1.0 - abs(dot(vN, vView)), 2.0);
  // Ripple from the last reflection.
  float du = abs(vUv.x * uLen - uHitU);
  float ripple = uHitAge < 1.0 ? smoothstep(0.35, 0.0, abs(du - uHitAge * 5.0)) * (1.0 - uHitAge) * 3.0 : 0.0;
  float a = (0.12 + edge * 0.55 + scan * 0.08 + rim * 0.5 + side * 0.8 + base * 0.7 + ripple) * top * uAlpha;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

interface WView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  born: number;
  expires: number;
  seen: boolean;
}

/** Hex-grid energy barriers for reflect walls. */
export class WallViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, WView>();
  private time = 0;

  constructor(private readonly colorOf: (ownerId: number) => number) {}

  onReflect(wallId: number, x: number, z: number): void {
    const v = this.views.get(wallId);
    if (!v) return;
    const local = v.mesh.worldToLocal(new THREE.Vector3(x, 1, z));
    const len = v.mat.uniforms.uLen!.value as number;
    v.mat.uniforms.uHitU!.value = local.x + len / 2;
    v.mat.uniforms.uHitAge!.value = 0;
  }

  sync(walls: readonly Wall[], dt: number, worldTime: number): void {
    this.time += dt;
    for (const v of this.views.values()) v.seen = false;
    for (const w of walls) {
      let v = this.views.get(w.id);
      if (!v) {
        const len = w.halfLen * 2;
        const c = teamColor(this.colorOf(w.ownerId)).clone().multiplyScalar(1.5);
        const mat = new THREE.ShaderMaterial({
          vertexShader: vert,
          fragmentShader: frag,
          uniforms: {
            uColor: { value: c },
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uHitU: { value: 0 },
            uHitAge: { value: 9 },
            uLen: { value: len },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        const geo = new THREE.PlaneGeometry(len, HEIGHT, 1, 1);
        geo.translate(0, HEIGHT / 2, 0);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 5;
        // Local X along the wall tangent (-ny, nx).
        mesh.position.set(w.x, 0.02, w.y);
        mesh.rotation.y = -Math.atan2(w.nx, -w.ny);
        this.group.add(mesh);
        v = { mesh, mat, born: w.born, expires: w.expires, seen: true };
        this.views.set(w.id, v);
      }
      v.seen = true;
      const age = worldTime - v.born;
      const left = v.expires - worldTime;
      const alpha = Math.min(1, age / 0.15) * Math.min(1, left / 0.4);
      v.mat.uniforms.uAlpha!.value = alpha * (left < 1 ? 0.6 + 0.4 * Math.sin(this.time * 30) : 1);
      v.mat.uniforms.uTime!.value = this.time;
      v.mat.uniforms.uHitAge!.value = (v.mat.uniforms.uHitAge!.value as number) + dt;
      // Pop-up: rise from the ground.
      v.mesh.scale.y = Math.min(1, age / 0.12);
    }
    for (const [id, v] of this.views) {
      if (!v.seen) {
        this.group.remove(v.mesh);
        v.mesh.geometry.dispose();
        v.mat.dispose();
        this.views.delete(id);
      }
    }
  }
}
