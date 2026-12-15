import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Warlock } from '../core/types';
import { teamColor } from './palette';
import type { Particles } from './Particles';
import type { Shockwaves } from './Shockwaves';
import { RUNE_COLORS } from './RuneView';
import { SKINS, type SkinDef } from '../core/meta';
import { createGlowTexture } from './textures/stoneTexture';

let glowTex: THREE.Texture | null = null;

export const LAVA_Y = -3.0;
/** Visual scale of the model relative to its collision circle. */
const MODEL_SCALE = 1.4;
const HOVER_Y = 0.32;
const UP = new THREE.Vector3(0, 1, 0);

interface ClothLayer {
  mesh: THREE.Mesh;
  base: Float32Array;
  neckY: number;
  hemY: number;
}

let sigilTex: THREE.Texture | null = null;

/** Additive rim-lit bubble (ward / shield). */
function fresnelMaterial(color: THREE.Color, power = 2.2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uAlpha: { value: 1 }, uPower: { value: power } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAlpha; uniform float uPower;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPower);
        gl_FragColor = vec4(uColor * (0.08 + f) * uAlpha, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
export function setSigilTexture(t: THREE.Texture): void {
  sigilTex = t;
}

/** Procedural limbless hooded warlock: crooked hat, layered cloak, glowing eyes, floating crystal staff. */
export class WarlockView {
  readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly yaw = new THREE.Group();
  private readonly staff = new THREE.Group();
  private readonly hat = new THREE.Group();
  private readonly faceGlow: THREE.Sprite;
  private readonly shield: THREE.Mesh;
  private readonly shieldMat: THREE.ShaderMaterial;
  private readonly ward: THREE.Mesh;
  private readonly wardMat: THREE.ShaderMaterial;
  /** Squash/stretch spring (0 = rest, + = stretched tall). */
  private squash = 0;
  private squashVel = 0;
  private hatPop = 0;
  private hatSpin = 0;
  private wasAirborne = false;
  private auraAcc = 0;
  private readonly crystalMat: THREE.MeshBasicMaterial;
  private readonly eyeMat: THREE.MeshBasicMaterial;
  private readonly clothMats: THREE.MeshStandardMaterial[] = [];
  private readonly cloth: ClothLayer[] = [];
  private readonly sigil: THREE.Mesh;
  private readonly sigilMat: THREE.MeshBasicMaterial;
  private readonly color: THREE.Color;
  private readonly phase = Math.random() * Math.PI * 2;

  private y = HOVER_Y;
  private lean = new THREE.Quaternion();
  private tumbleAxis = new THREE.Vector3(1, 0, 0);
  private tumbleAngle = 0;
  private tumbleFlips = 0;
  private lastTumbleMax = 0;
  private flash = 0;
  private castAnim = 0;
  private deathT = -1;
  private burnAcc = 0;
  private trailAcc = 0;
  private lastX = 0;
  private lastZ = 0;
  readonly isPlayer: boolean;
  private readonly trailColor: [number, number, number] | null;

  constructor(w: Warlock, private readonly particles: Particles, private readonly waves: Shockwaves) {
    this.isPlayer = w.isPlayer;
    this.color = teamColor(w.colorIndex).clone();
    const c = this.color;

    const skin = SKINS[w.skin] ?? SKINS.apprentice;
    const trim = skin.trim ? new THREE.Color(skin.trim) : null;
    const tc = skin.trail ? new THREE.Color(skin.trail) : null;
    this.trailColor = tc ? [tc.r * 4, tc.g * 4, tc.b * 4] : null;
    const dark = skin.cloak ? new THREE.Color(skin.cloak) : new THREE.Color(0.05, 0.045, 0.07).lerp(c, 0.22);
    const outerMat = this.makeCloth(dark, 0.85);
    // Skins keep a strip of team colour in the shawl so teams stay readable.
    const shawlMat = this.makeCloth(trim ? dark.clone().lerp(trim, 0.38) : c.clone().multiplyScalar(0.62), 0.7);
    const liningMat = this.makeCloth(new THREE.Color(0.22, 0.02, 0.06).lerp(trim ?? c, trim ? 0.3 : 0.12), 0.9);
    const hatMat = this.makeCloth(skin.cloak ? dark.clone().lerp(trim!, 0.12) : new THREE.Color(0.06, 0.05, 0.08).lerp(c, 0.4), 0.75);

    // Cloak layers (lathe profiles: [radius, y] from neck down to hem). Bell-shaped, tattered, floating.
    this.addCloth([[0.16, 0.9], [0.44, 0.5], [0.5, 0.16], [0.4, -0.12]], liningMat, 10, 0.16);
    this.addCloth([[0.24, 1.36], [0.42, 1.18], [0.64, 0.6], [0.6, -0.06]], outerMat, 14, 0.26);
    // Wide shoulder mantle: gives a readable silhouette from the overhead camera.
    this.addCloth([[0.28, 1.46], [0.66, 1.33], [0.94, 1.1], [0.97, 0.95]], shawlMat, 12, 0.14);
    const trimMat = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.7) });
    // Mantle + hem trims share one draw call.
    const t1 = new THREE.TorusGeometry(0.93, 0.03, 3, 28).rotateX(Math.PI / 2).translate(0, 1.0, 0);
    const t2 = new THREE.TorusGeometry(0.6, 0.025, 3, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0);
    this.yaw.add(new THREE.Mesh(mergeGeometries([t1, t2])!, trimMat));

    // High collar flaps behind the head.
    const flaps: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.62 + i * 0.19); // arc behind the head (-X side)
      m4.makeRotationFromEuler(new THREE.Euler(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5)).setPosition(Math.cos(a) * 0.36, 1.62, Math.sin(a) * 0.36);
      flaps.push(new THREE.ConeGeometry(0.12, 0.55, 3).toNonIndexed().applyMatrix4(m4));
    }
    const collar = new THREE.Mesh(mergeGeometries(flaps)!, shawlMat);
    collar.castShadow = true;
    this.yaw.add(collar);


    // Hood: open-fronted shell + black void inside.
    const hoodGeo = new THREE.SphereGeometry(0.43, 9, 7, Math.PI + 0.75, Math.PI * 2 - 1.5, 0, Math.PI * 0.8);
    hoodGeo.scale(1, 1.12, 1);
    const hood = new THREE.Mesh(hoodGeo, outerMat);
    hood.position.y = 1.55;
    hood.castShadow = true;
    this.yaw.add(hood);
    const voidMesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 6), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    voidMesh.position.set(0.02, 1.52, 0);
    voidMesh.scale.set(1, 1.1, 1);
    this.yaw.add(voidMesh);
    // Hood peak (pointed cowl tip at back).
    const peak = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 6), outerMat);
    peak.position.set(-0.28, 1.72, 0);
    peak.rotation.z = 1.1;
    this.yaw.add(peak);

    // Eyes.
    this.eyeMat = new THREE.MeshBasicMaterial({
      color: (skin.eyes ? new THREE.Color(skin.eyes) : c.clone().lerp(new THREE.Color(1, 1, 1), 0.35)).multiplyScalar(8),
    });
    const eyeGeo = new THREE.SphereGeometry(0.075, 6, 4);
    for (const side of [-1, 1]) {
      const e = new THREE.Mesh(eyeGeo, this.eyeMat);
      // The skull mask sits in front of the hood void, so its eyes come forward too.
      e.position.set(skin.hat === 'skull' ? 0.49 : 0.33, 1.52, side * 0.11);
      e.scale.set(0.6, 1.25, 1);
      this.yaw.add(e);
    }
    // Soft glow spilling out of the hood so the face reads from above.
    glowTex ??= createGlowTexture();
    this.faceGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: this.eyeMat.color.clone().multiplyScalar(0.18),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.faceGlow.position.set(0.5, 1.5, 0);
    this.faceGlow.scale.setScalar(0.9);
    this.yaw.add(this.faceGlow);

    // Hat (style depends on skin).
    const bandMat = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.2) });
    const trimGlow = new THREE.MeshBasicMaterial({ color: (trim ?? c).clone().multiplyScalar(3) });
    this.buildHat(skin, hatMat, trimGlow);
    const hat = this.hat;
    if (skin.hat !== 'horns' && skin.hat !== 'skull') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(skin.hat === 'spire' ? 0.31 : 0.37, 0.04, 4, 14), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.1;
      hat.add(band);
    }
    hat.position.set(-0.06, 1.88, 0);
    hat.rotation.set(0.18, 0, 0.3);
    this.yaw.add(hat);

    // Floating crystal staff.
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.045, 1.45, 5),
      new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.7, flatShading: true }),
    );
    rod.castShadow = true;
    this.staff.add(rod);
    this.crystalMat = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(4) });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), this.crystalMat);
    crystal.scale.set(1, 2.1, 1);
    crystal.position.y = 0.98;
    crystal.name = 'crystal';
    this.staff.add(crystal);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 3, 10), bandMat);
    halo.position.y = 0.98;
    halo.rotation.x = Math.PI / 2;
    halo.name = 'halo';
    this.staff.add(halo);
    this.staff.position.set(0.15, 0.9, 0.82);
    this.yaw.add(this.staff);

    // Shield-charge barrier (front hemisphere) and ward bubble.
    this.shieldMat = fresnelMaterial(c.clone().multiplyScalar(3.5), 1.4);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 8, 0, Math.PI), this.shieldMat);
    this.shield.rotation.y = Math.PI / 2;
    this.shield.position.set(0.25, 1.05, 0);
    this.shield.scale.set(0.8, 1.15, 1.05);
    this.shield.visible = false;
    this.yaw.add(this.shield);
    const wc = RUNE_COLORS.ward;
    this.wardMat = fresnelMaterial(new THREE.Color(wc[0], wc[1], wc[2]), 2.6);
    this.ward = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 2), this.wardMat);
    this.ward.position.y = 1.1;
    this.ward.visible = false;
    this.root.add(this.ward);

    this.tilt.add(this.yaw);
    this.root.add(this.tilt);

    // Ground sigil (not tilted).
    this.sigilMat = new THREE.MeshBasicMaterial({
      color: c.clone().multiplyScalar(w.isPlayer ? 2.2 : 1.1),
      alphaMap: sigilTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sz = w.isPlayer ? 3.4 : 2.7;
    this.sigil = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), this.sigilMat);
    this.sigil.rotation.x = -Math.PI / 2;
    this.sigil.renderOrder = 3;

    this.lastX = w.pos.x;
    this.lastZ = w.pos.y;
  }

  /** The ground sigil lives in world space (added to scene by owner). */
  get sigilMesh(): THREE.Mesh {
    return this.sigil;
  }

  private buildHat(skin: SkinDef, hatMat: THREE.Material, glow: THREE.Material): void {
    const hat = this.hat;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, setup?: (m: THREE.Mesh) => void) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = mat !== glow;
      setup?.(m);
      hat.add(m);
      return m;
    };
    const brim = (r: number) => add(new THREE.CylinderGeometry(r, r + 0.04, 0.05, 11), hatMat);
    switch (skin.hat) {
      case 'crown': {
        brim(0.52);
        add(bentConeGeometry(0.36, 0.95, 9, 6, 0.25), hatMat, (m) => (m.position.y = 0.02));
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          add(new THREE.ConeGeometry(0.075, 0.42 + (i % 2) * 0.18, 4), glow, (m) => {
            m.position.set(Math.cos(a) * 0.4, 0.22, Math.sin(a) * 0.4);
            m.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
          });
        }
        break;
      }
      case 'spire': {
        brim(0.6);
        add(bentConeGeometry(0.33, 2.05, 8, 8, 0.08), hatMat, (m) => (m.position.y = 0.02));
        add(new THREE.OctahedronGeometry(0.16, 0), glow, (m) => {
          m.position.set(-0.05, 2.12, 0);
          m.scale.set(1, 1.8, 1);
        });
        break;
      }
      case 'horns': {
        const bone = new THREE.MeshStandardMaterial({ color: 0x2a2030, roughness: 0.5, flatShading: true, emissive: 0x3a0a5a, emissiveIntensity: 0.5 });
        for (const side of [-1, 1]) {
          add(bentConeGeometry(0.12, 0.95, 6, 6, 0.5), bone, (m) => {
            m.position.set(0.05, -0.05, side * 0.24);
            m.rotation.set(side * 0.75, 0, 0.35);
          });
        }
        break;
      }
      case 'halo': {
        brim(0.62);
        add(bentConeGeometry(0.36, 1.45, 9, 7, 0.3), hatMat, (m) => (m.position.y = 0.02));
        add(new THREE.TorusGeometry(0.45, 0.035, 4, 20), glow, (m) => {
          m.position.set(-0.08, 1.05, 0);
          m.rotation.set(Math.PI / 2 + 0.25, 0.15, 0);
          m.name = 'skinHalo';
        });
        break;
      }
      case 'skull': {
        const boneMat = new THREE.MeshStandardMaterial({ color: 0xd8dcc8, roughness: 0.6, flatShading: true });
        for (let i = 0; i < 3; i++) {
          add(new THREE.ConeGeometry(0.07, 0.4, 4), boneMat, (m) => m.position.set(-0.05 - i * 0.12, 0.1, (i - 1) * 0.17));
        }
        // Bone mask in the hood (eyes glow through it).
        const mask = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 0), boneMat);
        mask.position.set(0.36, 1.5, 0);
        mask.scale.set(0.45, 1.1, 1.0);
        this.yaw.add(mask);
        break;
      }
      default: {
        brim(0.74);
        add(bentConeGeometry(0.42, 2.05, 9, 9, 1.0), hatMat, (m) => (m.position.y = 0.02));
        add(new THREE.TorusGeometry(0.76, 0.022, 3, 24), glow, (m) => (m.rotation.x = Math.PI / 2));
      }
    }
  }

  private makeCloth(col: THREE.Color, rough: number): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color: col,
      roughness: rough,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0, 0, 0),
    });
    this.clothMats.push(m);
    return m;
  }

  private addCloth(profile: Array<[number, number]>, mat: THREE.Material, segs: number, zig: number): void {
    const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
    const geo = new THREE.LatheGeometry(pts, segs);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const hemY = profile[profile.length - 1]![1];
    const neckY = profile[0]![1];
    // Zig-zag hem.
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - hemY) < 1e-4) {
        const a = Math.atan2(pos.getZ(i), pos.getX(i));
        const k = Math.round(((a + Math.PI) / (Math.PI * 2)) * segs);
        pos.setY(i, hemY + (k % 2 === 0 ? -zig : zig * 0.6));
      }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    this.yaw.add(mesh);
    this.cloth.push({ mesh, base: Float32Array.from(pos.array as Float32Array), neckY, hemY });
  }

  onHit(impulse: number): void {
    this.flash = Math.min(1, 0.45 + impulse * 0.025);
    // Impact squash, then the launch stretches the body along the flight.
    this.squashVel += Math.min(8, impulse * 0.3);
  }

  onCast(): void {
    this.castAnim = 1;
  }

  /**
   * @param x,z interpolated ground position
   * @param facing interpolated facing angle (core convention)
   */
  update(w: Warlock, x: number, z: number, facing: number, dt: number, time: number, onGround: boolean): void {
    const vx = (x - this.lastX) / Math.max(dt, 1e-4);
    const vz = (z - this.lastZ) / Math.max(dt, 1e-4);
    this.lastX = x;
    this.lastZ = z;

    // --- Death animations ---
    if (!w.alive) {
      if (this.deathT < 0) this.startDeath(w, x, z);
      this.deathT += dt;
      const t = this.deathT;
      if (w.deathCause === 'lava') {
        this.y = Math.max(LAVA_Y - 2.5, this.y - dt * (1.4 + t * 2));
        this.tilt.rotateOnWorldAxis(UP, dt * 6);
        this.root.scale.setScalar(MODEL_SCALE * Math.max(0.01, 1 - t * 0.6));
        if (t < 0.9) this.burn(x, z, dt, 3);
      } else {
        this.y += dt * 6;
        this.root.scale.setScalar(MODEL_SCALE * Math.max(0.01, 1 - t * 3));
      }
      this.root.position.set(x, this.y, z);
      this.sigil.visible = false;
      this.root.visible = t < 1.6;
      return;
    }
    this.root.visible = true;
    this.root.scale.setScalar(MODEL_SCALE);

    // --- Height: hover over ground, dip to lava surface when off the island ---
    const bob = Math.sin(time * 2.4 + this.phase) * 0.07;
    const targetY = onGround ? HOVER_Y + bob : LAVA_Y + 0.35 + bob * 0.5;
    const rate = targetY < this.y ? 7 : 5;
    this.y += (targetY - this.y) * Math.min(1, dt * rate);

    // --- Tumble arc + spin ---
    let arc = 0;
    if (w.tumble > 0 && w.tumbleMax > 0) {
      if (w.tumbleMax !== this.lastTumbleMax) {
        // New knockback: choose spin axis perpendicular to knock direction.
        this.lastTumbleMax = w.tumbleMax;
        const kl = Math.hypot(w.knockVel.x, w.knockVel.y) || 1;
        this.tumbleAxis.set(w.knockVel.y / kl, 0, -w.knockVel.x / kl);
        this.tumbleFlips = w.tumbleMax > 0.75 ? Math.min(3, Math.round(w.tumbleMax * 1.3)) : 0;
        this.tumbleAngle = 0;
        if (this.tumbleFlips > 0) this.hatPop = 1;
      }
      const p = 1 - w.tumble / w.tumbleMax;
      const h = Math.min(4.2, Math.max(0, (w.tumbleMax - 0.3) * 3.1));
      arc = h * 4 * p * (1 - p);
      const ease = 1 - Math.pow(1 - p, 2.2);
      this.tumbleAngle = this.tumbleFlips > 0 ? ease * this.tumbleFlips * Math.PI * 2 : Math.sin(p * Math.PI) * 0.7;
      // Spark trail while airborne.
      this.trailAcc += dt * (8 + w.tumbleMax * 10);
      while (this.trailAcc > 1) {
        this.trailAcc -= 1;
        this.particles.emit({
          x, y: this.y + arc + 1.0, z, count: 2, speed: 0.4, life: [0.35, 0.75], size: [0.45, 0.8],
          color: this.trailColor ?? [this.color.r * 3, this.color.g * 3, this.color.b * 3], gravity: 0, jitter: 0.3,
        });
      }
    } else {
      this.lastTumbleMax = 0;
      this.tumbleAngle *= Math.max(0, 1 - dt * 10);
    }

    // --- Landing: squash + dust ring ---
    const airborne = arc > 0.35;
    if (this.wasAirborne && !airborne && w.alive) {
      this.squashVel -= 5;
      if (onGround) {
        this.waves.spawn(x, 0.06, z, 0.6, 2.6, 0.45, [this.color.r * 1.5, this.color.g * 1.5, this.color.b * 1.5]);
        this.particles.emit({
          x, y: 0.2, z, count: 18, speed: 3.2, dir: [0, 0.25, 0], cone: 1, life: [0.25, 0.5], size: [0.35, 0.6],
          color: [1.6, 1.2, 1.0], colorEnd: [0.2, 0.12, 0.1], gravity: -2, drag: 4, jitter: 0.3,
        });
      }
    }
    this.wasAirborne = airborne;

    // Squash/stretch spring.
    this.squashVel += (-90 * this.squash - 11 * this.squashVel) * dt;
    this.squash += this.squashVel * dt;
    this.squash = Math.max(-0.42, Math.min(0.5, this.squash));
    const sq = 1 + this.squash;
    this.yaw.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));

    // Hat pops off the head during big tumbles, spins, and drops back on.
    if (this.hatPop > 0) {
      this.hatPop = w.tumble > 0 ? 1 : Math.max(0, this.hatPop - dt * 3);
      const p = w.tumbleMax > 0 && w.tumble > 0 ? 1 - w.tumble / w.tumbleMax : 1;
      this.hatSpin += dt * 13 * this.hatPop;
      const lift = Math.sin(Math.min(1, p) * Math.PI) * 2.1 * this.hatPop;
      this.hat.position.set(-0.06 - lift * 0.3, 1.88 + lift, 0);
      this.hat.rotation.set(0.16 + this.hatSpin, 0, 0.24 + lift * 0.6);
    } else {
      this.hatSpin = 0;
      this.hat.position.set(-0.06, 1.88, 0);
      this.hat.rotation.set(0.18, 0, 0.3);
    }

    this.root.position.set(x, this.y + arc, z);

    // --- Lean toward movement ---
    const sp = Math.hypot(vx, vz);
    const leanAmt = Math.min(0.38, sp * 0.055);
    const qLean = new THREE.Quaternion();
    if (sp > 0.05) qLean.setFromAxisAngle(new THREE.Vector3(vz / sp, 0, -vx / sp), leanAmt);
    this.lean.slerp(qLean, Math.min(1, dt * 8));
    const qT = new THREE.Quaternion().setFromAxisAngle(this.tumbleAxis, this.tumbleAngle);
    this.tilt.quaternion.copy(qT).multiply(this.lean);
    // Pivot the tumble around the body centre.
    this.tilt.position.set(0, 1.0, 0);
    this.yaw.position.set(0, -1.0, 0);
    this.yaw.rotation.y = -facing;

    // --- Cloak sway (local space) ---
    const cy = Math.cos(facing);
    const sy = Math.sin(facing);
    const lvx = vx * cy + vz * sy; // forward component
    const lvz = -vx * sy + vz * cy; // right component (local +Z)
    for (const layer of this.cloth) this.swayCloth(layer, lvx, lvz, time, w.tumble > 0);

    // --- Staff float + cast thrust ---
    this.castAnim = Math.max(0, this.castAnim - dt * 5);
    const thrust = Math.sin(Math.min(1, this.castAnim) * Math.PI) * 0.55;
    this.staff.position.set(0.15 + thrust, 0.9 + Math.sin(time * 3.1 + this.phase) * 0.08, 0.82 - thrust * 0.4);
    this.staff.rotation.set(0.1, 0, -0.18 - thrust * 0.9);
    if (w.tumble > 0) {
      // Flail.
      const f = Math.min(1, w.tumble * 2);
      this.staff.rotation.x += Math.sin(time * 23 + this.phase) * 0.9 * f;
      this.staff.rotation.z += Math.cos(time * 19) * 0.7 * f;
      this.staff.position.z += 0.35 * f;
    }
    const halo = this.staff.getObjectByName('halo');
    if (halo) halo.rotation.z = time * 2;
    const crystalBoost = 1 + this.castAnim * 2.5;
    this.crystalMat.color.copy(this.color).multiplyScalar(4 * crystalBoost);
    if (w.buffs.power > 0) {
      const pc = RUNE_COLORS.power;
      const k = 0.6 + 0.4 * Math.sin(time * 12);
      this.crystalMat.color.setRGB(pc[0] * 1.5 * k * crystalBoost, pc[1] * 1.5 * k * crystalBoost, pc[2] * 1.5 * k * crystalBoost);
    }

    // --- Charge shield + buff auras ---
    const charging = w.chargeTime > 0;
    this.shield.visible = charging;
    if (charging) {
      this.shieldMat.uniforms.uAlpha!.value = 0.8 + 0.2 * Math.sin(time * 40);
      this.particles.emit({
        x, y: this.y + 1, z, count: 3, speed: 2, dir: [-w.chargeDirX, 0, -w.chargeDirY], cone: 0.3,
        life: [0.15, 0.3], size: [0.4, 0.7], color: [this.color.r * 4, this.color.g * 4, this.color.b * 4], gravity: 0, drag: 2, jitter: 0.6,
      });
    }
    const wardLeft = w.buffs.ward;
    this.ward.visible = wardLeft > 0;
    if (wardLeft > 0) {
      this.wardMat.uniforms.uAlpha!.value = (wardLeft < 1.2 ? 0.5 + 0.5 * Math.sin(time * 28) : 1) * (0.9 + 0.1 * Math.sin(time * 4));
      this.ward.rotation.y = time * 0.6;
    }
    this.auraAcc += dt;
    if (this.auraAcc > 0.045) {
      this.auraAcc = 0;
      if (this.trailColor && sp > 2) {
        this.particles.emit({ x, y: this.y + 0.15, z, count: 1, speed: 0.3, life: [0.35, 0.6], size: [0.25, 0.4], color: this.trailColor, gravity: 0.8, jitter: 0.35 });
      }
      const skinHalo = this.hat.getObjectByName('skinHalo');
      if (skinHalo) skinHalo.rotation.z = time * 1.5;
      if (w.buffs.haste > 0 && sp > 1) {
        const hc = RUNE_COLORS.haste;
        this.particles.emit({ x, y: this.y + 0.25, z, count: 2, speed: 0.5, life: [0.3, 0.55], size: [0.3, 0.5], color: hc, gravity: 0.5, jitter: 0.5 });
      }
      if (w.buffs.power > 0) {
        const pc = RUNE_COLORS.power;
        const a = time * 6;
        this.particles.emit({
          x: x + Math.cos(a) * 0.9, y: this.y + 1.2, z: z + Math.sin(a) * 0.9, count: 1, speed: 0.3,
          life: [0.3, 0.5], size: [0.35, 0.5], color: pc, gravity: 1, jitter: 0.1,
        });
      }
    }

    // --- Hit flash / lava burn ---
    this.flash = Math.max(0, this.flash - dt * 6);
    const burning = w.inLava;
    const flick = burning ? 0.6 + 0.4 * Math.sin(time * 30 + this.phase) : 0;
    for (const m of this.clothMats) {
      const f = this.flash * 1.1;
      m.emissive.setRGB(f * (0.6 + this.color.r * 0.5) + flick * 1.6, f * (0.6 + this.color.g * 0.5) + flick * 0.35, f * (0.6 + this.color.b * 0.5) + flick * 0.05);
    }
    if (burning) this.burn(x, z, dt, 1);

    // --- Sigil ---
    this.sigil.visible = onGround;
    this.sigil.position.set(x, 0.03, z);
    this.sigil.rotation.z = time * 0.6 + this.phase;
    const sigilFade = Math.max(0, 1 - arc * 0.6);
    this.sigilMat.color.copy(this.color).multiplyScalar((this.isPlayer ? 2.2 : 1.1) * sigilFade);
  }

  private swayCloth(layer: ClothLayer, lvx: number, lvz: number, time: number, tumbling: boolean): void {
    const pos = layer.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const b = layer.base;
    const span = layer.neckY - layer.hemY;
    const dragX = Math.max(-1, Math.min(1, -lvx * 0.06)) * (tumbling ? 1.8 : 1);
    const dragZ = Math.max(-1, Math.min(1, -lvz * 0.06)) * (tumbling ? 1.8 : 1);
    for (let i = 0; i < arr.length; i += 3) {
      const y = b[i + 1]!;
      const wgt = Math.pow(Math.max(0, (layer.neckY - y) / span), 1.6);
      if (wgt <= 0) continue;
      const a = Math.atan2(b[i + 2]!, b[i]!);
      const flutter = Math.sin(time * 5.5 + a * 3 + this.phase) * 0.045 * wgt;
      arr[i] = b[i]! + dragX * 0.35 * wgt + Math.cos(a) * flutter;
      arr[i + 1] = y + Math.abs(dragX + dragZ) * 0.12 * wgt;
      arr[i + 2] = b[i + 2]! + dragZ * 0.35 * wgt + Math.sin(a) * flutter;
    }
    pos.needsUpdate = true;
  }

  private burn(x: number, z: number, dt: number, mult: number): void {
    this.burnAcc += dt * 40 * mult;
    const n = Math.floor(this.burnAcc);
    this.burnAcc -= n;
    if (n <= 0) return;
    this.particles.emit({
      x, y: this.y + 0.6, z, count: n, speed: 2.5, dir: [0, 1, 0], cone: 0.5,
      life: [0.3, 0.7], size: [0.4, 0.8], color: [5, 1.6, 0.3], colorEnd: [0.8, 0.05, 0], gravity: 3, jitter: 0.5,
    });
  }

  private startDeath(w: Warlock, x: number, z: number): void {
    this.deathT = 0;
    const c = this.color;
    if (w.deathCause === 'lava') {
      this.particles.emit({
        x, y: LAVA_Y + 0.3, z, count: 70, speed: 9, spread: 0.7, dir: [0, 1, 0], cone: 0.45,
        life: [0.6, 1.4], size: [0.4, 1.0], color: [7, 2.6, 0.5], colorEnd: [1.2, 0.08, 0], gravity: -12, jitter: 0.6,
      });
    } else {
      this.particles.emit({
        x, y: this.y + 1, z, count: 60, speed: 8, life: [0.4, 1.0], size: [0.4, 0.9],
        color: [c.r * 6, c.g * 6, c.b * 6], gravity: -4, jitter: 0.4,
      });
    }
    this.particles.emit({
      x, y: this.y + 1.2, z, count: 30, speed: 4, life: [0.5, 1.1], size: [0.3, 0.6],
      color: [c.r * 5, c.g * 5, c.b * 5], gravity: 2, jitter: 0.3,
    });
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
    this.sigil.geometry.dispose();
    this.sigilMat.dispose();
  }
}

/** Witch-hat cone whose tip bends backward (-X) with a slight crumple. */
function bentConeGeometry(r: number, h: number, radial: number, rows: number, bend: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const rr = r * Math.pow(1 - t, 1.15) + (i === rows ? 0 : 0.012);
    pts.push(new THREE.Vector2(i === rows ? 0.001 : rr, t * h));
  }
  const geo = new THREE.LatheGeometry(pts, radial);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / h;
    pos.setX(i, pos.getX(i) - bend * t * t * t * 1.4);
    pos.setY(i, y - bend * 0.35 * t * t * t);
    // Crumple rings.
    const crumple = 1 + Math.sin(t * 17) * 0.05 * t;
    pos.setZ(i, pos.getZ(i) * crumple);
  }
  geo.computeVertexNormals();
  return geo;
}
