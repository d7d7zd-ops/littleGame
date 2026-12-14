import { DT } from '../core/config';
import { emptyInput, type PlayerInput } from '../core/types';
import { World } from '../core/world';
import { Input } from '../input/Input';
import { platform } from '../platform/crazygames';
import { GameView } from '../render/GameView';
import { teamHex } from '../render/palette';
import type { Quality } from '../render/Renderer';
import { Hud, MenuScreen } from '../ui/hud';
import { HighlightDirector, type Highlight } from './Highlights';

export type AppState = 'menu' | 'playing';

export interface GameOptions {
  seed?: number;
  /** Start straight into an all-bot spectator match (debug / screenshots). */
  botsOnly: boolean;
  quality?: Quality;
  hud: boolean;
}

const BOT_COUNT = 9;
const MAX_STEPS = 8;
/** Seconds after a round ends before the next one starts. */
const ROUND_GAP = 4.5;

export class Game {
  readonly view: GameView;
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly menu: MenuScreen;
  world!: World;
  state: AppState = 'menu';
  private acc = 0;
  private last = 0;
  private paused = false;
  private adPaused = false;
  timeScale = 1;
  private readonly highlights = new HighlightDirector();
  /** Active slow-motion: real seconds left, total, and target scale. */
  private slow = { left: 0, total: 0, scale: 1 };
  /** Real seconds of hit-stop freeze remaining. */
  private hitstop = 0;
  private roundOverAt = -1;
  private seed: number;
  private readonly playerInput: PlayerInput = emptyInput();
  private readonly inputMap = new Map<number, PlayerInput>();
  private autoQuality: boolean;
  private frameTimes: number[] = [];
  private qualityCheckAt = 4;
  private clock = 0;

  constructor(private readonly canvas: HTMLCanvasElement, uiRoot: HTMLElement, private readonly opts: GameOptions) {
    this.seed = opts.seed ?? (Math.random() * 1e9) | 0;
    this.autoQuality = !opts.quality;
    const labelRoot = document.createElement('div');
    labelRoot.className = 'labels';
    uiRoot.appendChild(labelRoot);
    this.view = new GameView(canvas, labelRoot, opts.quality ?? 'high');
    this.input = new Input(canvas);
    this.hud = new Hud(uiRoot, teamHex);
    this.menu = new MenuScreen(uiRoot, () => this.startMatch());
    this.hud.setVisible(opts.hud);

    window.addEventListener('resize', () => this.resize());
    this.resize();

    document.addEventListener('visibilitychange', () => {
      this.paused = document.hidden;
      if (document.hidden) platform.gameplayStop();
      else if (this.state === 'playing' && this.world.phase !== 'over') platform.gameplayStart();
    });
    platform.onAdStart = () => {
      this.adPaused = true;
    };
    platform.onAdEnd = () => {
      this.adPaused = false;
      this.last = performance.now();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.state === 'playing' && this.world.phase === 'over') this.nextRound();
    });

    if (opts.botsOnly) {
      this.menu.show(false);
      this.newWorld(false);
      this.state = 'playing';
    } else {
      this.newWorld(false); // attract mode behind the menu
      this.hud.setVisible(false);
      this.view.showLabels = false;
      this.menu.show(true);
    }
  }

  private resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.view.resize(w, h);
  }

  private newWorld(withHuman: boolean): void {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    const count = BOT_COUNT + (withHuman ? 1 : 0);
    this.world = new World({ seed: this.seed, count, humanId: withHuman ? 0 : -1 });
    this.view.attach(this.world);
    this.hud.attach(this.world);
    this.roundOverAt = -1;
    this.highlights.reset();
    this.slow.left = 0;
    this.hitstop = 0;
    this.view.setHighlight(false);
  }

  startMatch(): void {
    this.menu.show(false);
    this.hud.setVisible(this.opts.hud);
    this.view.showLabels = true;
    this.state = 'playing';
    this.newWorld(true);
    platform.gameplayStart();
  }

  private nextRound(): void {
    this.newWorld(this.state === 'playing' && !this.opts.botsOnly);
    if (this.state === 'playing' && !this.opts.botsOnly) platform.gameplayStart();
  }

  start(): void {
    this.last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused && !this.adPaused) this.frame(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Advance simulation + presentation by real time dt. */
  frame(dt: number, draw = true): void {
    this.clock += dt;
    const scale = this.timeScale * this.effectScale(dt);
    this.acc += dt * scale;
    let steps = 0;
    while (this.acc >= DT && steps < MAX_STEPS) {
      this.step();
      this.acc -= DT;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.hud.update(this.world, dt);
    this.view.render(this.acc / DT, dt * scale, draw, dt);
    if (draw && this.autoQuality) this.trackPerf(dt);
  }

  private step(): void {
    const w = this.world;
    this.inputMap.clear();
    if (w.humanId >= 0) {
      const me = w.warlocks[w.humanId]!;
      this.input.enabled = me.alive && w.phase === 'fight';
      this.input.sample(
        (x, y, out) => this.view.rig.screenToGround(x, y, out),
        DT,
        (s) => w.canCast(me, s),
        this.playerInput,
      );
      this.inputMap.set(w.humanId, this.playerInput);
    }
    w.step(this.inputMap);
    const events = w.drainEvents();
    if (events.length) {
      this.view.handleEvents(events);
      this.hud.handleEvents(events, w);
      for (const e of events) {
        if (e.type === 'roundEnd') this.onRoundEnd(e.winnerId);
        if (e.type === 'hit' && w.humanId >= 0 && (e.targetId === w.humanId || e.sourceId === w.humanId) && e.impulse >= 16) {
          this.hitstop = Math.max(this.hitstop, Math.min(0.09, 0.03 + e.impulse * 0.002));
        }
      }
      const hl = this.highlights.consume(events, w);
      if (hl) this.startSlowmo(hl);
    }
    if (this.roundOverAt >= 0 && w.time - this.roundOverAt > ROUND_GAP) this.nextRound();
  }

  /** True while a slow-motion highlight is playing (debug / QA). */
  get inSlowmo(): boolean {
    return this.slow.left > 0;
  }

  private startSlowmo(h: Highlight): void {
    this.slow = { left: h.duration, total: h.duration, scale: h.scale };
    this.view.setHighlight(true, h.x, h.y);
    this.hud.showHighlight(h.title, h.duration + 0.4);
  }

  /** Combined slow-mo / hit-stop multiplier for this real frame. */
  private effectScale(dt: number): number {
    let k = 1;
    if (this.slow.left > 0) {
      this.slow.left -= dt;
      const elapsed = this.slow.total - this.slow.left;
      const easeIn = Math.min(1, elapsed / 0.08);
      const easeOut = Math.min(1, Math.max(0, this.slow.left) / 0.35);
      const w = Math.min(easeIn, easeOut);
      k *= 1 + (this.slow.scale - 1) * w;
      if (this.slow.left <= 0) this.view.setHighlight(false);
    }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      k *= 0.05;
    }
    return k;
  }

  private onRoundEnd(winnerId: number): void {
    const w = this.world;
    this.roundOverAt = w.time;
    if (this.state !== 'playing' || w.humanId < 0) return;
    platform.gameplayStop();
    const me = w.warlocks[w.humanId]!;
    if (winnerId === w.humanId) {
      this.hud.showBanner('VICTORY!', `${me.kills} knockout${me.kills === 1 ? '' : 's'}`, ROUND_GAP, 'win');
      platform.happytime();
    } else {
      const winner = w.warlocks[winnerId];
      this.hud.showBanner(`#${me.placement} PLACE`, winner ? `${winner.name} wins the round` : 'Round over', ROUND_GAP, 'bad');
    }
  }

  private trackPerf(dt: number): void {
    if (this.clock < 3) return;
    this.frameTimes.push(dt);
    if (this.clock < this.qualityCheckAt) return;
    this.qualityCheckAt = this.clock + 3;
    const ft = this.frameTimes.sort((a, b) => a - b);
    const median = ft[Math.floor(ft.length / 2)] ?? 0;
    this.frameTimes = [];
    const r = this.view.renderer;
    if (median > 0.024) {
      if (r.quality === 'high') r.setQuality('medium');
      else if (r.quality === 'medium') r.setQuality('low');
      this.resize();
    }
  }
}
