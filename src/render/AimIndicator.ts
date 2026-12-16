import * as THREE from 'three';

const lineVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const lineFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uLen;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  // Dashes flowing outward along the line; soft edges across; fade at both ends.
  float along = vUv.x * uLen;
  float dash = step(0.45, fract(along * 0.9 - uTime * 1.6));
  float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
  float ends = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x) * 0.6);
  float a = (0.35 + 0.65 * dash) * pow(across, 0.6) * ends * uAlpha;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

/**
 * Ground aim guide for the human: dashed line from the mage toward the cursor, clamped to the
 * fireball range, with a reticle at the landing point (dimmed when the cursor is out of range).
 */
export class AimIndicator {
  readonly group = new THREE.Group();
  private readonly line: THREE.Mesh;
  private readonly lineMat: THREE.ShaderMaterial;
  private readonly reticle: THREE.Mesh;
  private readonly reticleMat: THREE.MeshBasicMaterial;
  private readonly inner: THREE.Mesh;
  private time = 0;
  private alpha = 0;

  constructor(color: THREE.Color) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0.5, 0, 0); // starts at the origin, extends along +X
    this.lineMat = new THREE.ShaderMaterial({
      vertexShader: lineVert,
      fragmentShader: lineFrag,
      uniforms: { uColor: { value: color.clone().multiplyScalar(1.6) }, uTime: { value: 0 }, uLen: { value: 1 }, uAlpha: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.line = new THREE.Mesh(geo, this.lineMat);
    this.line.renderOrder = 7;
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: color.clone().multiplyScalar(2),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.RingGeometry(0.42, 0.56, 32);
    ring.rotateX(-Math.PI / 2);
    this.reticle = new THREE.Mesh(ring, this.reticleMat);
    this.reticle.renderOrder = 7;
    const dot = new THREE.CircleGeometry(0.12, 12);
    dot.rotateX(-Math.PI / 2);
    this.inner = new THREE.Mesh(dot, this.reticleMat);
    this.inner.renderOrder = 7;
    this.group.add(this.line, this.reticle, this.inner);
    this.group.visible = false;
  }

  /**
   * @param visible whether the guide should show (player alive and fighting)
   * @param px,pz player position; @param ax,az cursor ground point; @param range fireball range
   * @param ready fireball off cooldown (guide is brighter)
   */
  update(dt: number, visible: boolean, px: number, pz: number, ax: number, az: number, range: number, ready: boolean): void {
    this.time += dt;
    this.alpha += ((visible ? (ready ? 1 : 0.45) : 0) - this.alpha) * Math.min(1, dt * 10);
    this.group.visible = this.alpha > 0.02;
    if (!this.group.visible) return;
    const dx = ax - px;
    const dz = az - pz;
    const d = Math.hypot(dx, dz);
    const start = 1.2; // begin just outside the mage
    const len = Math.max(0.01, Math.min(d, range) - start);
    const ang = Math.atan2(dz, dx);
    const ux = d > 1e-3 ? dx / d : 1;
    const uz = d > 1e-3 ? dz / d : 0;
    this.line.position.set(px + ux * start, 0.06, pz + uz * start);
    this.line.rotation.y = -ang;
    this.line.scale.set(len, 1, 0.22);
    this.lineMat.uniforms.uTime!.value = this.time;
    this.lineMat.uniforms.uLen!.value = len;
    this.lineMat.uniforms.uAlpha!.value = this.alpha * (d > start ? 1 : 0);
    const inRange = d <= range;
    const end = Math.min(d, range);
    const rx = px + ux * end;
    const rz = pz + uz * end;
    this.reticle.position.set(rx, 0.07, rz);
    this.inner.position.set(rx, 0.07, rz);
    const pulse = 1 + Math.sin(this.time * 6) * 0.08;
    this.reticle.scale.setScalar((inRange ? 1 : 0.75) * pulse);
    this.reticle.rotation.y = this.time;
    this.reticleMat.opacity = this.alpha * (inRange ? 0.9 : 0.4);
  }
}
