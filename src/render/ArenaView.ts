import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ring, RingState } from '../core/types';
import { createRuneStrip, createStoneMaps, type StoneMaps } from './textures/stoneTexture';
import type { Particles } from './Particles';

interface Segment {
  mesh: THREE.Group;
  home: THREE.Vector3;
  /** Collapse animation state. */
  delay: number;
  vy: number;
  spinAxis: THREE.Vector3;
  spin: number;
  falling: boolean;
  midAngle: number;
  midRadius: number;
}

interface RingView {
  index: number;
  outer: number;
  inner: number;
  segments: Segment[];
  topMat: THREE.MeshStandardMaterial;
  bandMat: THREE.MeshBasicMaterial;
  state: RingState;
  stateTime: number;
}

const BAND_SOLID = new THREE.Color(1.5, 0.42, 0.07);
const BAND_WARN = new THREE.Color(7.0, 0.55, 0.18);
const SEG_COUNTS = [6, 9, 12, 15];
const THICKNESS = [2.6, 2.1, 1.8, 1.5];
const BEVEL = 0.22;
const GAP = 0.07;

/** Concentric collapsible stone rings floating over lava. */
export class ArenaView {
  readonly group = new THREE.Group();
  private readonly rings: RingView[] = [];
  private readonly maps: StoneMaps;
  private readonly sideMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly runeStrip: THREE.CanvasTexture;
  private time = 0;
  private frost = 0;
  private frostTarget = 0;
  private readonly sideBase = new THREE.Color();

  constructor(radii: readonly number[], private readonly particles: Particles) {
    this.maps = createStoneMaps(512, 1337);
    for (const t of [this.maps.map, this.maps.bumpMap, this.maps.emissiveMap]) t.repeat.set(1 / 7, 1 / 7);
    this.runeStrip = createRuneStrip();

    const sideMap = this.maps.map.clone();
    sideMap.repeat.set(1 / 5, 1 / 5);
    sideMap.needsUpdate = true;
    this.sideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.62, 0.55, 0.56),
      map: sideMap,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
    });
    addMacroVariation(this.sideMat);
    this.sideBase.copy(this.sideMat.color);
    this.rockMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.16, 0.13, 0.14),
      roughness: 0.95,
      flatShading: true,
      emissive: new THREE.Color(0.35, 0.06, 0.0),
      emissiveIntensity: 0.25,
    });

    radii.forEach((outer, i) => this.buildRing(i, i === 0 ? 0 : radii[i - 1]!, outer));
  }

  private buildRing(index: number, inner: number, outer: number): void {
    const topMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(1, 1, 1),
      map: this.maps.map,
      bumpMap: this.maps.bumpMap,
      bumpScale: 2.2,
      emissiveMap: this.maps.emissiveMap,
      emissive: new THREE.Color(1.0, 0.45, 0.15),
      emissiveIntensity: 0.32,
      roughness: 0.82,
      metalness: 0.05,
      flatShading: true,
    });
    addMacroVariation(topMat);
    const bandMat = new THREE.MeshBasicMaterial({
      color: BAND_SOLID.clone(),
      alphaMap: this.runeStrip,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: true,
    });
    const rv: RingView = { index, inner, outer, segments: [], topMat, bandMat, state: 'solid', stateTime: 0 };
    const n = SEG_COUNTS[index] ?? 12;
    const thick = THICKNESS[index] ?? 1.6;
    const rnd = mulberry(index * 977 + 13);

    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2 + (index * 0.37);
      const a1 = ((s + 1) / n) * Math.PI * 2 + (index * 0.37);
      const seg = this.buildSegment(rv, a0, a1, thick, rnd);
      rv.segments.push(seg);
      this.group.add(seg.mesh);
    }
    this.rings.push(rv);
  }

  private buildSegment(rv: RingView, a0: number, a1: number, thick: number, rnd: () => number): Segment {
    const { inner, outer, index } = rv;
    const ri = inner > 0 ? inner + GAP + BEVEL : 0;
    const ro = outer - BEVEL;
    const gapA0 = a0 + (GAP + BEVEL) / ro;
    const gapA1 = a1 - (GAP + BEVEL) / ro;
    const midA = (a0 + a1) / 2;
    const midR = inner > 0 ? (inner + outer) / 2 : outer * 0.55;

    const shape = new THREE.Shape();
    const outerSteps = Math.max(2, Math.ceil(((gapA1 - gapA0) * ro) / 1.7));
    if (ri > 0) {
      const ga0 = a0 + (GAP + BEVEL) / ri;
      const ga1 = a1 - (GAP + BEVEL) / ri;
      shape.moveTo(Math.cos(ga0) * ri, Math.sin(ga0) * ri);
      for (let k = 0; k <= outerSteps; k++) {
        const a = gapA0 + ((gapA1 - gapA0) * k) / outerSteps;
        shape.lineTo(Math.cos(a) * ro, Math.sin(a) * ro);
      }
      const innerSteps = Math.max(1, Math.ceil(((ga1 - ga0) * ri) / 1.7));
      for (let k = innerSteps; k >= 0; k--) {
        const a = ga0 + ((ga1 - ga0) * k) / innerSteps;
        shape.lineTo(Math.cos(a) * ri, Math.sin(a) * ri);
      }
    } else {
      // Pie wedge for the central disc, with a small gap at the centre.
      const c = (GAP + BEVEL) * 1.6;
      shape.moveTo(Math.cos(midA) * c, Math.sin(midA) * c);
      for (let k = 0; k <= outerSteps; k++) {
        const a = gapA0 + ((gapA1 - gapA0) * k) / outerSteps;
        shape.lineTo(Math.cos(a) * ro, Math.sin(a) * ro);
      }
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thick,
      steps: 1,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: BEVEL,
      bevelSegments: 1,
      curveSegments: 1,
    });
    // Extrude along +Z → rotate so it extends downward with the top surface at y = 0.
    geo.rotateX(Math.PI / 2);
    geo.translate(0, -BEVEL, 0);
    // Rotating by +90° maps shape (x, y) → world (x, 0, y), matching core coordinates.

    const cx = Math.cos(midA) * midR;
    const cz = Math.sin(midA) * midR;
    geo.translate(-cx, 0, -cz);
    roughen(geo, rnd, 0.06);

    const g = new THREE.Group();
    const body = new THREE.Mesh(geo, [rv.topMat, this.sideMat]);
    body.receiveShadow = true;
    body.castShadow = false;
    g.add(body);

    // Underside: jagged stalactites.
    const nSpikes = 2 + Math.floor(((gapA1 - gapA0) * (outer + inner)) / 6);
    const spikes: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < nSpikes; k++) {
      const a = gapA0 + rnd() * (gapA1 - gapA0);
      const r = (ri || 0.8) + rnd() * (ro - (ri || 0.8));
      const h = thick * (0.8 + rnd() * 1.6) + (index === 0 ? 2.5 : 0);
      const rad = 0.6 + rnd() * 1.1 + (index === 0 ? 0.8 : 0);
      const cone = new THREE.ConeGeometry(rad, h, 5, 1);
      cone.rotateX(Math.PI);
      cone.rotateY(rnd() * Math.PI);
      m4.makeRotationZ((rnd() - 0.5) * 0.25).setPosition(Math.cos(a) * r - cx, -thick - h / 2 + 0.3, Math.sin(a) * r - cz);
      cone.applyMatrix4(m4);
      spikes.push(cone.index ? cone.toNonIndexed() : cone);
    }
    // One draw call for all stalactites of this segment.
    const merged = mergeGeometries(spikes);
    if (merged) g.add(new THREE.Mesh(merged, this.rockMat));
    spikes.forEach((x) => x.dispose());

    // Glowing rune band along the outer edge.
    const band = createArcBand(ro - 0.5, ro - 0.2, gapA0 + 0.02, gapA1 - 0.02, 2.6);
    band.translate(-cx, 0.025, -cz);
    const bandMesh = new THREE.Mesh(band, rv.bandMat);
    bandMesh.renderOrder = 2;
    g.add(bandMesh);

    g.position.set(cx, 0, cz);
    return {
      mesh: g,
      home: g.position.clone(),
      delay: 0,
      vy: 0,
      spinAxis: new THREE.Vector3(-Math.sin(midA), 0, Math.cos(midA)),
      spin: 0,
      falling: false,
      midAngle: midA,
      midRadius: midR,
    };
  }

  /** Reset to a fresh arena (new round). */
  reset(): void {
    for (const rv of this.rings) {
      rv.state = 'solid';
      rv.stateTime = this.time;
      rv.bandMat.color.copy(BAND_SOLID);
      rv.topMat.emissive.setRGB(1.0, 0.45, 0.15);
      for (const s of rv.segments) {
        s.mesh.visible = true;
        s.mesh.position.copy(s.home);
        s.mesh.quaternion.identity();
        s.falling = false;
        s.vy = 0;
      }
    }
  }

  /** Visible island radius (for lava edge glow). */
  get visibleRadius(): number {
    for (let i = this.rings.length - 1; i >= 0; i--) if (this.rings[i]!.state !== 'collapsed') return this.rings[i]!.outer;
    return this.rings[0]!.outer;
  }

  /** Frozen Island modifier: frosty stone (eases in/out). */
  setFrost(on: boolean): void {
    this.frostTarget = on ? 1 : 0;
  }

  private applyFrost(dt: number): void {
    const prev = this.frost;
    this.frost += (this.frostTarget - this.frost) * Math.min(1, dt * 2.5);
    if (Math.abs(this.frost - prev) < 1e-4 && this.frost !== this.frostTarget) return;
    const f = this.frost;
    frostUniform.value = f;
    for (const rv of this.rings) {
      rv.topMat.color.setRGB(1 - 0.18 * f, 1 - 0.02 * f, 1 + 0.2 * f);
      rv.topMat.roughness = 0.82 - 0.42 * f;
      rv.topMat.metalness = 0.05 + 0.15 * f;
      if (rv.state === 'solid') rv.topMat.emissive.setRGB(1.0 - 0.6 * f, 0.45 + 0.45 * f, 0.15 + 0.95 * f);
    }
    this.sideMat.color.copy(this.sideBase).lerp(new THREE.Color(0.7, 0.85, 1.05), f * 0.7);
  }

  update(dt: number, coreRings: readonly Ring[]): { collapsedNow: number[] } {
    this.time += dt;
    this.applyFrost(dt);
    const collapsedNow: number[] = [];
    for (const rv of this.rings) {
      const cr = coreRings[rv.index];
      if (cr && cr.state !== rv.state) {
        if (cr.state === 'collapsed') this.startCollapse(rv);
        if (cr.state === 'solid') {
          // Arena reset.
          this.reset();
        }
        rv.state = cr.state;
        rv.stateTime = this.time;
        if (cr.state === 'collapsed') collapsedNow.push(rv.index);
      }
      this.animateRing(rv, dt);
    }
    return { collapsedNow };
  }

  private animateRing(rv: RingView, dt: number): void {
    const t = this.time - rv.stateTime;
    if (rv.state === 'solid') {
      const flick = 0.85 + 0.15 * Math.sin(this.time * 1.3 + rv.index * 1.7);
      rv.bandMat.color.copy(BAND_SOLID).multiplyScalar(flick);
      return;
    }
    if (rv.state === 'warning') {
      // Accelerating red pulse + shaking segments + falling grit.
      const freq = 3 + t * 3.5;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * freq * Math.PI);
      rv.bandMat.color.copy(BAND_SOLID).lerp(BAND_WARN, 0.4 + 0.6 * pulse);
      rv.topMat.emissive.setRGB(1.0 + 2.5 * pulse, 0.25, 0.05);
      const amp = 0.02 + t * 0.03;
      for (const s of rv.segments) {
        s.mesh.position.set(
          s.home.x + (Math.random() - 0.5) * amp,
          s.home.y + (Math.random() - 0.5) * amp,
          s.home.z + (Math.random() - 0.5) * amp,
        );
        if (Math.random() < dt * 3) {
          const a = s.midAngle + (Math.random() - 0.5) * 0.4;
          this.particles.emit({
            x: Math.cos(a) * rv.outer, y: -0.4, z: Math.sin(a) * rv.outer,
            count: 4, speed: 1.2, life: [0.5, 1.0], size: [0.25, 0.45],
            color: [3.5, 1.1, 0.25], gravity: -9, drag: 0.5, jitter: 0.6,
          });
        }
      }
      return;
    }
    // Collapsed: segments fall and tumble into the lava.
    for (const s of rv.segments) {
      if (!s.mesh.visible) continue;
      if (t < s.delay) continue;
      if (!s.falling) {
        s.falling = true;
        this.particles.emit({
          x: s.mesh.position.x, y: 0.1, z: s.mesh.position.z,
          count: 14, speed: 4, spread: 0.8, dir: [0, 1, 0], cone: 0.7,
          life: [0.4, 0.9], size: [0.3, 0.6], color: [4, 1.4, 0.3], gravity: -10, jitter: 1.2,
        });
      }
      s.vy -= 16 * dt;
      s.mesh.position.y += s.vy * dt;
      const q = new THREE.Quaternion().setFromAxisAngle(s.spinAxis, s.spin * dt);
      s.mesh.quaternion.premultiply(q);
      if (s.mesh.position.y < -2.5 && s.mesh.position.y - s.vy * dt >= -2.5) {
        // Splash as it meets the lava surface.
        this.particles.emit({
          x: s.mesh.position.x, y: -2.3, z: s.mesh.position.z,
          count: 26, speed: 7, spread: 0.6, dir: [0, 1, 0], cone: 0.55,
          life: [0.5, 1.2], size: [0.35, 0.8], color: [6, 2.2, 0.4], colorEnd: [1.2, 0.1, 0], gravity: -14, jitter: 1.5,
        });
      }
      if (s.mesh.position.y < -14) s.mesh.visible = false;
    }
  }

  private startCollapse(rv: RingView): void {
    rv.bandMat.color.setRGB(0, 0, 0);
    rv.topMat.emissive.setRGB(3, 0.4, 0.05);
    for (const s of rv.segments) {
      s.mesh.position.copy(s.home);
      s.delay = Math.random() * 0.45;
      s.vy = 0.8 + Math.random() * 1.2;
      s.spin = (0.5 + Math.random() * 0.9) * (Math.random() < 0.8 ? 1 : -1);
      s.falling = false;
    }
  }
}

/**
 * Breaks up texture tiling: a large-scale world-space value-noise tint (brightness + slight
 * warm/cool shift + soot patches) multiplied into the material's diffuse colour.
 */
/** Shared frost amount (0..1) for every stone material (Frozen Island modifier). */
const frostUniform = { value: 0 };

function addMacroVariation(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFrost = frostUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMacroPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMacroPos;
        uniform float uFrost;
        float mHash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
        float mNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(mHash(i), mHash(i + vec2(1, 0)), u.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec2 q = vMacroPos.xz;
          float n = mNoise(q * 0.07) * 0.6 + mNoise(q * 0.19 + 7.3) * 0.3 + mNoise(q * 0.55 + 2.1) * 0.1;
          float soot = smoothstep(0.62, 0.8, mNoise(q * 0.11 + 19.0));
          vec3 tint = mix(vec3(0.55, 0.6, 0.72), vec3(1.35, 1.18, 1.0), smoothstep(0.28, 0.72, n));
          diffuseColor.rgb *= tint * (1.0 - soot * 0.45);
          // Frost: pale ice settles on the stone, thicker in patches.
          float ice = uFrost * (0.55 + 0.45 * smoothstep(0.3, 0.7, mNoise(q * 0.35 + 3.7)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.78, 0.95) * (0.75 + 0.5 * n), ice * 0.62);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'macro-stone';
}

function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Small vertex jitter on side/bottom verts for a hand-cut look (top stays flat for gameplay readability). */
function roughen(geo: THREE.BufferGeometry, rnd: () => number, amt: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cache = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > -0.05) continue; // keep top surface flat
    const key = `${pos.getX(i).toFixed(3)},${y.toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let off = cache.get(key);
    if (!off) {
      off = [(rnd() - 0.5) * amt * 4, (rnd() - 0.5) * amt * 6, (rnd() - 0.5) * amt * 4];
      cache.set(key, off);
    }
    pos.setXYZ(i, pos.getX(i) + off[0], y + off[1], pos.getZ(i) + off[2]);
  }
  geo.computeVertexNormals();
}

/** Flat arc band in XZ with U running along the arc (period metres per strip repeat). */
function createArcBand(r0: number, r1: number, a0: number, a1: number, period: number): THREE.BufferGeometry {
  const steps = Math.max(4, Math.ceil(((a1 - a0) * r1) / 0.6));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rm = (r0 + r1) / 2;
  for (let k = 0; k <= steps; k++) {
    const a = a0 + ((a1 - a0) * k) / steps;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.push(c * r0, 0, s * r0, c * r1, 0, s * r1);
    const u = ((a - a0) * rm) / period;
    uv.push(u, 0, u, 1);
    if (k < steps) {
      const b = k * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
