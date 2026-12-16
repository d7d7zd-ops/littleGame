import * as THREE from 'three';
import { ARENA, WARLOCK } from '../core/config';
import { AimIndicator } from './AimIndicator';
import { MeteorViews } from './MeteorView';
import type { GameEvent } from '../core/events';
import type { World } from '../core/world';
import { ArenaView } from './ArenaView';
import { CameraRig } from './CameraRig';
import { createLavaMaterial } from './lava/LavaMaterial';
import { teamColor } from './palette';
import { Particles } from './Particles';
import { ProjectileViews } from './ProjectileView';
import { Renderer, type Quality } from './Renderer';
import { RUNE_COLORS, RuneViews } from './RuneView';
import { Shockwaves } from './Shockwaves';
import { WallViews } from './WallView';
import { createGlowTexture, createSigilTexture } from './textures/stoneTexture';
import { LAVA_Y, setSigilTexture, WarlockView } from './WarlockView';

interface Label {
  el: HTMLDivElement;
  bar: HTMLDivElement;
  kb: HTMLSpanElement;
  lastHp: number;
  lastKb: number;
}

/** Knockback % colour ramp: white → yellow → orange → red. */
function kbColor(pct: number): string {
  const stops: Array<[number, [number, number, number]]> = [
    [0, [255, 255, 255]], [25, [255, 232, 90]], [55, [255, 150, 40]], [90, [255, 60, 40]],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i]!;
    const [p0, c0] = stops[i - 1]!;
    if (pct <= p1) {
      const t = (pct - p0) / (p1 - p0);
      return `rgb(${c0.map((v, k) => Math.round(v + (c1[k]! - v) * t)).join(',')})`;
    }
  }
  return 'rgb(255,60,40)';
}

/** Presentation of a World: reads state, consumes events, never mutates the simulation. */
export class GameView {
  readonly renderer: Renderer;
  readonly rig: CameraRig;
  private readonly particles = new Particles(5000);
  private readonly arena: ArenaView;
  private readonly lava: THREE.Mesh;
  private readonly lavaMat: THREE.ShaderMaterial;
  private readonly projectiles: ProjectileViews;
  private readonly walls: WallViews;
  private readonly runes: RuneViews;
  private readonly waves = new Shockwaves();
  private aim: AimIndicator | null = null;
  private readonly meteors: MeteorViews;
  private fxAcc = 0;
  private quakeAt = 0;
  private gustAt = 0;
  /** Ambient modifier sounds are played by the game layer (audio lives outside render). */
  onAmbientSound: (name: 'rumble' | 'gust') => void = () => {};
  private readonly aimPoint = { x: 0, z: 0 };
  /** Cinematic focus (slow-mo highlight): world XZ + strength 0..1. */
  private cine = { x: 0, z: 0, k: 0, target: 0 };
  private warlocks: WarlockView[] = [];
  private readonly labels: Label[] = [];
  private readonly tmp = new THREE.Vector3();
  private time = 0;
  private emberAcc = 0;
  private world: World | null = null;
  /** Id to follow with the camera (-1 = spectate the action). */
  followId = -1;
  /** Hide world-space labels (e.g. behind the title menu). */
  showLabels = true;
  /** Debug: camera focuses tightly on this warlock id (-1 = off). */
  debugFocusId = -1;

  constructor(canvas: HTMLCanvasElement, private readonly labelRoot: HTMLElement, quality: Quality) {
    this.renderer = new Renderer(canvas, quality);
    this.rig = new CameraRig(16 / 9);
    this.renderer.setCamera(this.rig.camera);
    const scene = this.renderer.scene;

    const sigil = createSigilTexture();
    setSigilTexture(sigil);

    this.lavaMat = createLavaMaterial();
    this.lava = new THREE.Mesh(new THREE.PlaneGeometry(420, 420, 1, 1), this.lavaMat);
    this.lava.rotation.x = -Math.PI / 2;
    this.lava.position.y = LAVA_Y;
    scene.add(this.lava);

    this.arena = new ArenaView(ARENA.ringRadii, this.particles);
    scene.add(this.arena.group);

    this.projectiles = new ProjectileViews(createGlowTexture(), this.particles);
    scene.add(this.projectiles.group);
    this.walls = new WallViews((ownerId) => this.world?.warlocks[ownerId]?.colorIndex ?? 0);
    scene.add(this.walls.group);
    this.runes = new RuneViews(sigil);
    scene.add(this.runes.group);
    scene.add(this.waves.group);
    this.meteors = new MeteorViews(this.particles);
    scene.add(this.meteors.group);
    scene.add(this.particles.points);
  }

  /** Bind to a (new) world: rebuild warlock views and labels. */
  attach(world: World): void {
    this.world = world;
    const scene = this.renderer.scene;
    for (const v of this.warlocks) {
      scene.remove(v.root);
      scene.remove(v.sigilMesh);
      v.dispose();
    }
    this.warlocks = world.warlocks.map((w) => {
      const v = new WarlockView(w, this.particles, this.waves);
      scene.add(v.root);
      scene.add(v.sigilMesh);
      return v;
    });
    this.arena.reset();
    for (const l of this.labels) l.el.remove();
    this.labels.length = 0;
    for (const w of world.warlocks) {
      const el = document.createElement('div');
      el.className = 'wl-label' + (w.isPlayer ? ' is-player' : '');
      const nameRow = document.createElement('div');
      nameRow.className = 'wl-row';
      const name = document.createElement('span');
      name.className = 'wl-name';
      name.textContent = w.name;
      name.style.color = '#' + teamColor(w.colorIndex).getHexString();
      const kb = document.createElement('span');
      kb.className = 'wl-kb';
      nameRow.append(name, kb);
      const barWrap = document.createElement('div');
      barWrap.className = 'wl-bar';
      const bar = document.createElement('div');
      bar.className = 'wl-bar-fill';
      barWrap.appendChild(bar);
      el.append(nameRow, barWrap);
      this.labelRoot.appendChild(el);
      this.labels.push({ el, bar, kb, lastHp: -1, lastKb: -1 });
    }
    this.followId = world.humanId;
    this.arena.setFrost(world.modifier === 'ice');
    if (this.aim) {
      this.renderer.scene.remove(this.aim.group);
      this.aim = null;
    }
    if (world.humanId >= 0) {
      this.aim = new AimIndicator(teamColor(world.warlocks[world.humanId]!.colorIndex));
      this.renderer.scene.add(this.aim.group);
    }
    const focus = world.humanId >= 0 ? world.warlocks[world.humanId]!.pos : { x: 0, y: 0 };
    this.rig.snap(focus.x * 0.6, focus.y * 0.6, world.arena.groundRadius);
  }

  resize(w: number, h: number): void {
    this.renderer.resize(w, h);
    this.rig.setAspect(w / h);
    this.particles.setViewportHeight(this.renderer.pixelHeight);
  }

  handleEvents(events: readonly GameEvent[]): void {
    const world = this.world;
    if (!world) return;
    for (const e of events) {
      switch (e.type) {
        case 'cast': {
          this.warlocks[e.id]?.onCast();
          if (e.spell === 'fireball') {
            this.particles.emit({
              x: e.x + e.dirX * 1.1, y: 1.15, z: e.y + e.dirY * 1.1, count: 14, speed: 4, dir: [e.dirX, 0.2, e.dirY], cone: 0.5,
              life: [0.15, 0.35], size: [0.4, 0.8], color: [7, 2.8, 0.6], gravity: 0, drag: 4,
            });
          }
          break;
        }
        case 'blink': {
          const c = teamColor(world.warlocks[e.id]!.colorIndex);
          const col: [number, number, number] = [c.r * 6, c.g * 6, c.b * 6];
          this.particles.emit({ x: e.fromX, y: 1, z: e.fromY, count: 40, speed: 5, life: [0.25, 0.55], size: [0.35, 0.7], color: col, gravity: 0, drag: 4, jitter: 0.4 });
          this.particles.emit({ x: e.toX, y: 1, z: e.toY, count: 40, speed: 3.5, life: [0.25, 0.5], size: [0.35, 0.7], color: col, gravity: 0, drag: 5, jitter: 0.4 });
          const steps = 14;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            this.particles.emit({
              x: e.fromX + (e.toX - e.fromX) * t, y: 1, z: e.fromY + (e.toY - e.fromY) * t,
              count: 2, speed: 0.6, life: [0.2, 0.45], size: [0.3, 0.55], color: col, gravity: 0, jitter: 0.15,
            });
          }
          break;
        }
        case 'hit': {
          this.warlocks[e.targetId]?.onHit(e.impulse);
          if (e.cause === 'charge' || e.cause === 'slam') {
            this.waves.spawn(e.x, 1.0, e.y, 0.3, e.cause === 'charge' ? 2.4 : 1.6, 0.3, [1.4, 1.2, 1.0]);
          }
          if (e.cause === 'hook') {
            this.particles.emit({ x: e.x, y: 1.1, z: e.y, count: 18, speed: 5, life: [0.15, 0.35], size: [0.3, 0.6], color: [1.5, 2.8, 4.5], gravity: 0, drag: 4 });
          } else if (e.damage > 0) {
            this.particles.emit({
              x: e.x, y: 1.1, z: e.y, count: 26, speed: 7, dir: [e.dirX, 0.3, e.dirY], cone: 0.6,
              life: [0.2, 0.5], size: [0.4, 0.8], color: [8, 4, 1.2], gravity: -6, drag: 3,
            });
          }
          const involvesFollow = e.targetId === this.followId || e.sourceId === this.followId;
          const near = this.distToFocus(e.x, e.y) < 14;
          this.rig.addTrauma(involvesFollow ? Math.min(0.7, 0.18 + e.impulse * 0.02) : near ? Math.min(0.25, e.impulse * 0.008) : 0);
          break;
        }
        case 'projectileEnd':
          if (e.kind !== 'hook' || e.reason !== 'hit') this.projectiles.burst(e.kind, e.x, e.y, e.reason !== 'expire', e.projId);
          if (e.reason === 'blocked') this.waves.spawn(e.x, 1.1, e.y, 0.3, 1.8, 0.3, [1.2, 1.2, 1.5]);
          break;
        case 'reflect':
          this.walls.onReflect(e.wallId, e.x, e.y);
          this.particles.emit({ x: e.x, y: 1.15, z: e.y, count: 24, speed: 6, life: [0.15, 0.35], size: [0.35, 0.7], color: [3, 3.5, 4.5], gravity: 0, drag: 4 });
          break;
        case 'wallSpawn': {
          const owner = world.warlocks[e.ownerId];
          if (owner) {
            const c = teamColor(owner.colorIndex);
            this.particles.emit({ x: owner.pos.x, y: 0.5, z: owner.pos.y, count: 20, speed: 4, life: [0.2, 0.5], size: [0.3, 0.6], color: [c.r * 4, c.g * 4, c.b * 4], gravity: 0, drag: 3, jitter: 0.6 });
          }
          break;
        }
        case 'chargeStart': {
          const w = world.warlocks[e.id]!;
          const c = teamColor(w.colorIndex);
          this.waves.spawn(w.pos.x, 0.08, w.pos.y, 0.5, 2.4, 0.35, [c.r * 1.4, c.g * 1.4, c.b * 1.4]);
          break;
        }
        case 'runeSpawn': {
          const c = RUNE_COLORS[e.kind];
          this.waves.spawn(e.x, 0.06, e.y, 0.2, 2.2, 0.6, c);
          this.particles.emit({ x: e.x, y: 0.3, z: e.y, count: 26, speed: 6, dir: [0, 1, 0], cone: 0.25, life: [0.4, 0.9], size: [0.3, 0.6], color: c, gravity: -4, drag: 1.5, jitter: 0.4 });
          break;
        }
        case 'runePickup': {
          const c = RUNE_COLORS[e.kind];
          this.waves.spawn(e.x, 0.08, e.y, 0.4, 3.6, 0.5, c);
          this.particles.emit({ x: e.x, y: 1.2, z: e.y, count: 40, speed: 5, life: [0.3, 0.7], size: [0.35, 0.7], color: c, gravity: 2, drag: 2.5, jitter: 0.3 });
          if (e.id === this.followId) this.rig.addTrauma(0.15);
          break;
        }
        case 'lavaEnter':
          this.particles.emit({
            x: e.x, y: LAVA_Y + 0.3, z: e.y, count: 30, speed: 6, dir: [0, 1, 0], cone: 0.4,
            life: [0.4, 0.9], size: [0.35, 0.8], color: [6, 2.2, 0.4], colorEnd: [1.2, 0.08, 0], gravity: -12, jitter: 0.5,
          });
          break;
        case 'death':
          this.rig.addTrauma(e.id === this.followId ? 0.8 : 0.3);
          break;
        case 'meteorImpact': {
          this.particles.emit({
            x: e.x, y: 0.4, z: e.y, count: 90, speed: 11, spread: 0.6, dir: [0, 1, 0], cone: 0.75,
            life: [0.4, 1.1], size: [0.6, 1.4], color: [8, 3, 0.6], colorEnd: [1, 0.1, 0], gravity: -14, drag: 1.5, jitter: 1,
          });
          this.particles.emit({ x: e.x, y: 0.6, z: e.y, count: 12, speed: 0.5, life: [0.15, 0.25], size: [6, 9], color: [6, 2.4, 0.5], gravity: 0 });
          this.waves.spawn(e.x, 0.1, e.y, 0.5, 4.5, 0.5, [3, 1.2, 0.3]);
          this.rig.addTrauma(Math.max(0, 0.5 - this.distToFocus(e.x, e.y) * 0.02));
          break;
        }
        case 'ringCollapse':
          this.rig.addTrauma(0.45);
          break;
        default:
          break;
      }
    }
  }

  /** Ambient effects that sell the current round modifier. */
  private modifierAmbience(world: World, dt: number): void {
    if (world.modifier === 'none' || world.phase === 'countdown') return;
    const cx = this.rig.focusX;
    const cz = this.rig.focusZ;
    const rnd = (r: number) => (Math.random() * 2 - 1) * r;
    this.fxAcc += dt;
    switch (world.modifier) {
      case 'ice':
        while (this.fxAcc > 0.012) {
          this.fxAcc -= 0.012;
          this.particles.emit({
            x: cx + rnd(28), y: 4 + Math.random() * 10, z: cz + rnd(22), count: 1, speed: 0.8, life: [4, 6],
            size: [0.4, 0.75], color: [1.9, 2.1, 2.5], colorEnd: [1.1, 1.25, 1.6], gravity: -0.5, drag: 0.7,
          });
        }
        break;
      case 'gale': {
        const wd = world.wind();
        if (!wd) break;
        this.gustAt -= dt;
        if (this.gustAt <= 0) {
          this.gustAt = 2.2 + Math.random() * 2;
          this.onAmbientSound('gust');
        }
        while (this.fxAcc > 0.012) {
          this.fxAcc -= 0.012;
          // Streaks start upwind of the view and blow across it.
          const ox = cx - wd.x * 20 + rnd(24) * Math.abs(wd.y) + rnd(4);
          const oz = cz - wd.y * 20 + rnd(24) * Math.abs(wd.x) + rnd(4);
          this.particles.emit({
            x: ox, y: 0.4 + Math.random() * 3, z: oz, count: 1, speed: 15, dir: [wd.x, 0, wd.y], cone: 0.04,
            life: [1.8, 2.8], size: [0.35, 0.6], color: [1.8, 2.0, 2.2], colorEnd: [0.5, 0.55, 0.6], gravity: 0, drag: 0,
          });
        }
        break;
      }
      case 'quake':
        this.quakeAt -= dt;
        if (this.quakeAt <= 0) {
          this.quakeAt = 1 + Math.random() * 1.4;
          this.rig.addTrauma(0.14);
          this.onAmbientSound('rumble');
          const a = Math.random() * Math.PI * 2;
          const r = world.arena.groundRadius;
          this.particles.emit({
            x: Math.cos(a) * r, y: -0.5, z: Math.sin(a) * r, count: 24, speed: 2, life: [0.8, 1.4], size: [0.5, 1.0],
            color: [1.2, 0.9, 0.6], colorEnd: [0.2, 0.15, 0.1], gravity: -6, drag: 1, jitter: 1.5,
          });
        }
        this.fxAcc = 0;
        break;
      case 'frenzy':
      case 'runestorm': {
        const col: [number, number, number] = world.modifier === 'frenzy' ? [2.6, 0.9, 4.2] : [0.8, 3.4, 1.3];
        while (this.fxAcc > 0.05) {
          this.fxAcc -= 0.05;
          this.particles.emit({
            x: cx + rnd(22), y: 0.2, z: cz + rnd(16), count: 1, speed: 0.9, dir: [0, 1, 0], cone: 0.2,
            life: [1.5, 2.6], size: [0.2, 0.38], color: col, gravity: 0.3, drag: 0.5,
          });
        }
        break;
      }
      default:
        this.fxAcc = 0;
    }
  }

  private distToFocus(x: number, y: number): number {
    const c = this.rig.camera.position;
    return Math.hypot(x - c.x, y - (c.z - 18));
  }

  /** Draw a frame. alpha = interpolation factor between previous and current sim step. */
  /** Cursor ground point of the human player (for the aim guide). */
  setAim(x: number, z: number): void {
    this.aimPoint.x = x;
    this.aimPoint.z = z;
  }

  /** Start/stop the cinematic highlight focus. */
  setHighlight(on: boolean, x = 0, z = 0): void {
    this.cine.target = on ? 1 : 0;
    if (on) {
      this.cine.x = x;
      this.cine.z = z;
    }
  }

  /**
   * @param dt scaled (game) time for animation; realDt unscaled for camera smoothing.
   */
  render(alpha: number, dt: number, draw = true, realDt = dt): void {
    const world = this.world;
    if (!world) return;
    this.time += dt;
    const t = this.time;

    const q = this.renderer.quality;
    this.particles.budget = q === 'low' ? 0.45 : q === 'medium' ? 0.75 : 1;

    // Arena + lava.
    this.arena.update(dt, world.arena.rings);
    this.lavaMat.uniforms.uTime!.value = t;
    this.lavaMat.uniforms.uIslandRadius!.value = this.arena.visibleRadius;
    const ground = world.arena.groundRadius;

    // Warlocks.
    for (const w of world.warlocks) {
      const v = this.warlocks[w.id]!;
      const x = w.prevPos.x + (w.pos.x - w.prevPos.x) * alpha;
      const z = w.prevPos.y + (w.pos.y - w.prevPos.y) * alpha;
      const f = lerpAngle(w.prevFacing, w.facing, alpha);
      v.update(w, x, z, f, dt, t, !w.inLava);
    }
    this.projectiles.sync(world.projectiles, world.warlocks, alpha, dt, t);
    this.walls.sync(world.walls, dt, world.time);
    this.runes.sync(world.runes, t, world.time);
    this.waves.update(dt);
    this.meteors.sync(world.meteors, world.time, dt);
    this.modifierAmbience(world, dt);

    // Aim guide for the human.
    if (this.aim && world.humanId >= 0) {
      const me = world.warlocks[world.humanId]!;
      const px = me.prevPos.x + (me.pos.x - me.prevPos.x) * alpha;
      const pz = me.prevPos.y + (me.pos.y - me.prevPos.y) * alpha;
      const show = me.alive && world.phase === 'fight' && me.tumble <= 0 && this.showLabels;
      const ready = me.cooldowns.fireball <= 0 && me.castLock <= 0;
      this.aim.update(realDt, show, px, pz, this.aimPoint.x, this.aimPoint.z, world.spellStats(me, 'fireball').range, ready);
    }

    // Ambient embers rising from the lava around the island.
    this.emberAcc += dt * 26;
    while (this.emberAcc > 1) {
      this.emberAcc -= 1;
      const a = Math.random() * Math.PI * 2;
      const r = ground + 1 + Math.random() * 22;
      const fx = this.rig.camera.position.x;
      const fz = this.rig.camera.position.z - 16;
      this.particles.emit({
        x: fx * 0.5 + Math.cos(a) * r, y: LAVA_Y + 0.2, z: fz * 0.5 + Math.sin(a) * r, count: 1, speed: 1.2, dir: [0, 1, 0], cone: 0.4,
        life: [1.5, 3.2], size: [0.18, 0.4], color: [4.5, 1.4, 0.25], colorEnd: [1.2, 0.1, 0], gravity: 0.6, drag: 0.4,
      });
    }
    this.particles.update(dt);

    // Camera follow.
    let fx = 0;
    let fz = 0;
    const me = this.followId >= 0 ? world.warlocks[this.followId] : undefined;
    const debugFocus = this.debugFocusId >= 0 ? world.warlocks[this.debugFocusId] : undefined;
    if (debugFocus) {
      fx = debugFocus.pos.x;
      fz = debugFocus.pos.y;
    } else if (me && (me.alive || t - me.deathTime < 1.5)) {
      fx = me.pos.x * 0.85;
      fz = me.pos.y * 0.85;
    } else {
      // Spectate: centroid of the living.
      let n = 0;
      for (const w of world.warlocks) {
        if (!w.alive) continue;
        fx += w.pos.x;
        fz += w.pos.y;
        n++;
      }
      if (n > 0) {
        fx = (fx / n) * 0.6;
        fz = (fz / n) * 0.6;
      }
    }
    // Slow-mo highlight: pull focus toward the action.
    const c = this.cine;
    c.k += (c.target - c.k) * Math.min(1, realDt * 6);
    fx += (c.x - fx) * c.k;
    fz += (c.z - fz) * c.k;
    this.rig.zoom = 1 - 0.28 * c.k;
    this.renderer.setHighlight(c.k);
    this.rig.update(realDt, fx, fz, ground);

    // Shadow camera follows focus.
    const moon = this.renderer.moon;
    moon.target.position.set(fx, 0, fz);
    moon.position.set(fx - 18, 40, fz - 6);

    if (!draw) return;
    this.updateLabels(world, alpha);
    this.renderer.render(t);
  }

  private updateLabels(world: World, alpha: number): void {
    this.labelRoot.style.display = this.showLabels ? '' : 'none';
    if (!this.showLabels) return;
    const cam = this.rig.camera;
    const canvas = this.renderer.renderer.domElement;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    for (const wl of world.warlocks) {
      const l = this.labels[wl.id]!;
      if (!wl.alive) {
        l.el.style.display = 'none';
        continue;
      }
      const v = this.warlocks[wl.id]!;
      const x = wl.prevPos.x + (wl.pos.x - wl.prevPos.x) * alpha;
      const z = wl.prevPos.y + (wl.pos.y - wl.prevPos.y) * alpha;
      this.tmp.set(x, v.root.position.y + 3.6, z).project(cam);
      if (this.tmp.z > 1) {
        l.el.style.display = 'none';
        continue;
      }
      l.el.style.display = '';
      l.el.style.transform = `translate(${((this.tmp.x + 1) / 2) * w}px, ${((1 - this.tmp.y) / 2) * h}px) translate(-50%, -100%)`;
      const hp = Math.max(0, Math.round(wl.hp));
      if (hp !== l.lastHp) {
        l.lastHp = hp;
        const pct = hp / 100;
        l.bar.style.width = `${pct * 100}%`;
        l.bar.style.background = pct > 0.6 ? '#7dff6a' : pct > 0.3 ? '#ffd23a' : '#ff4a3a';
      }
      // Knockback multiplier (Smash-style %): the higher, the farther they fly.
      const kb = Math.round(wl.damageTaken * WARLOCK.knockbackScale * 100);
      if (kb !== l.lastKb) {
        const grew = kb > l.lastKb && l.lastKb >= 0;
        l.lastKb = kb;
        l.kb.textContent = `${kb}%`;
        l.kb.style.color = kbColor(kb);
        l.kb.style.display = kb > 0 || wl.isPlayer ? '' : 'none';
        l.kb.classList.toggle('hot', kb >= 60);
        if (grew) {
          l.kb.classList.remove('bump');
          void l.kb.offsetWidth;
          l.kb.classList.add('bump');
        }
      }
    }
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
