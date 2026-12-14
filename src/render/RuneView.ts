import * as THREE from 'three';
import type { Rune, RuneKind } from '../core/types';

export const RUNE_COLORS: Record<RuneKind, [number, number, number]> = {
  haste: [2.4, 3.4, 0.5],
  power: [4.2, 0.45, 1.4],
  ward: [0.6, 1.9, 4.4],
  heal: [0.6, 3.8, 1.1],
};

const beamVert = /* glsl */ `
varying float vY;
void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const beamFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vY;
void main() { gl_FragColor = vec4(uColor * pow(1.0 - vY, 2.2) * uAlpha, 1.0); }
`;

interface RView {
  group: THREE.Group;
  crystal: THREE.Mesh;
  beamMat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
  born: number;
  seen: boolean;
}

/** Floating rune crystals with a light beam and a spinning ground glyph. */
export class RuneViews {
  readonly group = new THREE.Group();
  private readonly views = new Map<number, RView>();
  private readonly geos: Record<RuneKind, THREE.BufferGeometry> = {
    haste: new THREE.TetrahedronGeometry(0.42, 0),
    power: new THREE.OctahedronGeometry(0.4, 0),
    ward: new THREE.IcosahedronGeometry(0.38, 0),
    heal: new THREE.DodecahedronGeometry(0.38, 0),
  };
  private readonly beamGeo = new THREE.CylinderGeometry(0.5, 0.75, 7, 12, 1, true);
  private readonly ringGeo = new THREE.PlaneGeometry(2.4, 2.4);

  constructor(private readonly sigil: THREE.Texture) {
    this.beamGeo.translate(0, 3.5, 0);
  }

  sync(runes: readonly Rune[], time: number, worldTime: number): void {
    for (const v of this.views.values()) v.seen = false;
    for (const r of runes) {
      let v = this.views.get(r.id);
      if (!v) {
        v = this.make(r);
        this.views.set(r.id, v);
      }
      v.seen = true;
      const age = worldTime - r.born;
      const pop = Math.min(1, age / 0.35);
      const s = (pop < 1 ? 1.5 * Math.sin(pop * Math.PI * 0.5) : 1) * 1.5;
      v.crystal.scale.setScalar(s);
      v.crystal.position.y = 1.25 + Math.sin(time * 2.6 + r.id) * 0.18;
      v.crystal.rotation.set(time * 0.7, time * 1.6, 0);
      v.beamMat.uniforms.uAlpha!.value = (0.35 + 0.1 * Math.sin(time * 5 + r.id)) * pop + (1 - pop) * 1.5;
      const ring = v.group.getObjectByName('ring');
      if (ring) ring.rotation.z = -time * 0.8;
    }
    for (const [id, v] of this.views) {
      if (!v.seen) {
        this.group.remove(v.group);
        v.beamMat.dispose();
        v.ringMat.dispose();
        (v.crystal.material as THREE.Material).dispose();
        this.views.delete(id);
      }
    }
  }

  private make(r: Rune): RView {
    const c = RUNE_COLORS[r.kind];
    const col = new THREE.Color(c[0], c[1], c[2]);
    const g = new THREE.Group();
    g.position.set(r.x, 0, r.y);
    const crystal = new THREE.Mesh(
      this.geos[r.kind],
      new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.15), emissive: col, emissiveIntensity: 1, flatShading: true, roughness: 0.3, metalness: 0.2 }),
    );
    crystal.castShadow = true;
    g.add(crystal);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: beamVert,
      fragmentShader: beamFrag,
      uniforms: { uColor: { value: col.clone().multiplyScalar(0.5) }, uAlpha: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(this.beamGeo, beamMat);
    beam.renderOrder = 6;
    g.add(beam);
    const ringMat = new THREE.MeshBasicMaterial({
      color: col.clone().multiplyScalar(0.8), alphaMap: this.sigil, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.name = 'ring';
    g.add(ring);
    this.group.add(g);
    return { group: g, crystal, beamMat, ringMat, born: r.born, seen: true };
  }
}
