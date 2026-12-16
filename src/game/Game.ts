import { DT } from '../core/config';
import { Match } from '../core/match';
import { emptyInput, type PlayerInput } from '../core/types';
import type { ShopItem } from '../core/upgrades';
import { World } from '../core/world';
import { Input } from '../input/Input';
import { platform } from '../platform/crazygames';
import { GameView } from '../render/GameView';
import { teamHex } from '../render/palette';
import type { Quality } from '../render/Renderer';
import { Hud } from '../ui/hud';
import { MenuScreen, RelicScreen, SchoolsScreen, WardrobeScreen } from '../ui/meta';
import { botSkillRange, SKIN_IDS } from '../core/meta';
import { awardMatch, buyOrEquipSkin, isSchoolUnlocked, type Profile } from '../core/profile';
import { RELICS, rollRelicOffer } from '../core/relics';
import { Rng } from '../core/rng';
import { RANDOM_MODIFIERS, type ModifierId } from '../core/modifiers';
import { PortraitRenderer } from '../render/Portraits';
import { loadProfile, saveProfile } from './profileStore';
import { audio, type SfxName } from '../audio/Audio';
import type { GameEvent } from '../core/events';
import { SettingsScreen } from '../ui/settings';
import { TutorialCoach } from '../ui/tutorial';
import { loadSettings, saveSettings, type Settings } from './settings';
import { PauseScreen } from '../ui/pause';
import { ResultsScreen } from '../ui/results';
import { ShopScreen } from '../ui/shop';
import { HighlightDirector, type Highlight } from './Highlights';

/**
 * menu     – title screen over an attract-mode bot brawl
 * round    – a match round is being played
 * roundEnd – round finished, banner showing, sim keeps running briefly
 * shop     – between rounds: spend gold
 * results  – match over: champion + stats
 */
export type AppState = 'menu' | 'round' | 'roundEnd' | 'shop' | 'results';

export interface GameOptions {
  seed?: number;
  /** Start straight into an all-bot spectator brawl (debug / screenshots). */
  botsOnly: boolean;
  quality?: Quality;
  hud: boolean;
  /** Debug: force a round modifier for attract / bot worlds. */
  modifier?: ModifierId;
}

const COMPETITORS = 10;
const MAX_STEPS = 8;
/** Seconds of the round-end banner before the shop / results open. */
const ROUND_END_GAP = 3.2;
/** Attract mode: seconds between finished brawls. */
const ATTRACT_GAP = 3.5;
const FAST_FORWARD = 4;

export class Game {
  readonly view: GameView;
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly menu: MenuScreen;
  private readonly shop: ShopScreen;
  private readonly results: ResultsScreen;
  private readonly pause: PauseScreen;
  private readonly schools: SchoolsScreen;
  private readonly wardrobe: WardrobeScreen;
  private readonly relics: RelicScreen;
  private readonly portraits = new PortraitRenderer();
  profile: Profile;
  settings: Settings;
  private readonly settingsScreen: SettingsScreen;
  private lastCountdown = -1;
  private readonly coach: TutorialCoach;
  private claimingRelic = false;
  world!: World;
  match: Match | null = null;
  state: AppState = 'menu';
  private acc = 0;
  private last = 0;
  private hidden = false;
  private adPaused = false;
  private userPaused = false;
  private fastForward = false;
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
    this.profile = loadProfile();
    this.settings = loadSettings();
    const fixedQuality = opts.quality ?? (this.settings.quality === 'auto' ? undefined : this.settings.quality);
    this.autoQuality = !fixedQuality;
    const labelRoot = document.createElement('div');
    labelRoot.className = 'labels';
    uiRoot.appendChild(labelRoot);
    this.view = new GameView(canvas, labelRoot, fixedQuality ?? 'high');
    this.setupAudio();
    this.view.onAmbientSound = (n) => {
      if (this.state === 'round' || this.state === 'menu') audio.play(n, undefined, undefined, this.state === 'menu' ? 0.3 : 1);
    };
    this.input = new Input(canvas);
    this.hud = new Hud(uiRoot, teamHex, () => this.skipRound());
    this.menu = new MenuScreen(uiRoot, {
      play: () => this.startMatch(),
      schools: () => this.schools.open(this.profile),
      wardrobe: () => this.openWardrobe(),
      relic: () => void this.claimRelic(),
      settings: () => this.settingsScreen.open(this.settings),
    });
    this.coach = new TutorialCoach(uiRoot, () => this.finishTutorial());
    this.settingsScreen = new SettingsScreen(uiRoot, (s) => this.applySettings(s), () => this.settingsScreen.close());
    this.schools = new SchoolsScreen(
      uiRoot,
      (id) => {
        if (!isSchoolUnlocked(this.profile, id)) return;
        this.profile.school = id;
        this.persist();
        this.schools.open(this.profile);
      },
      () => this.schools.close(),
    );
    this.wardrobe = new WardrobeScreen(
      uiRoot,
      (id) => {
        if (buyOrEquipSkin(this.profile, id)) {
          audio.play('buy');
          this.persist();
          this.openWardrobe();
        } else audio.play('deny');
      },
      () => this.wardrobe.close(),
    );
    this.relics = new RelicScreen(
      uiRoot,
      (id) => {
        this.profile.pendingRelic = id;
        this.persist();
        this.relics.close();
      },
      () => this.relics.close(),
    );
    this.shop = new ShopScreen(uiRoot, teamHex, (item) => this.buy(item), () => this.closeShop());
    this.results = new ResultsScreen(uiRoot, teamHex, () => this.startMatch(), () => this.toMenu());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        this.settingsScreen.close();
        this.schools.close();
        this.wardrobe.close();
        this.relics.close();
      }
    });
    this.pause = new PauseScreen(
      uiRoot,
      () => this.setPaused(false),
      () => this.toMenu(),
      () => this.settingsScreen.open(this.settings),
    );

    window.addEventListener('resize', () => this.resize());
    this.resize();

    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      audio.setMuted('hidden', document.hidden);
      this.syncGameplayEvent();
    });
    platform.onAdStart = () => {
      this.adPaused = true;
      audio.setMuted('ad', true);
      this.syncGameplayEvent();
    };
    platform.onAdEnd = () => {
      this.adPaused = false;
      audio.setMuted('ad', false);
      this.last = performance.now();
      this.syncGameplayEvent();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && (this.state === 'round' || this.state === 'roundEnd')) {
        e.preventDefault();
        this.setPaused(!this.userPaused);
      }
      if (e.code === 'Enter' && this.state === 'shop') {
        e.preventDefault();
        this.closeShop();
      }
    });

    if (opts.botsOnly) {
      this.menu.show(false);
      this.hud.setVisible(opts.hud);
      this.newAttractWorld();
    } else {
      this.toMenu();
    }
  }

  // ---------------------------------------------------------------- flow

  private finishTutorial(): void {
    this.coach.stop();
    if (!this.profile.tutorialDone) {
      this.profile.tutorialDone = true;
      this.persist();
    }
  }

  private toMenu(): void {
    this.setPaused(false, true);
    this.coach.stop();
    this.match = null;
    this.state = 'menu';
    this.shop.close();
    this.results.close();
    this.hud.setVisible(false);
    this.view.showLabels = false;
    this.view.rig.orbit = false;
    this.menu.render(this.profile, platform.adsAvailable);
    this.menu.show(true);
    audio.setMood('menu');
    this.newAttractWorld();
    this.syncGameplayEvent();
  }

  private newAttractWorld(): void {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    // Attract mode shows off round modifiers half of the time.
    const r = new Rng(this.seed);
    const modifier = this.opts.modifier ?? (r.next() < 0.5 ? 'none' : r.pick(RANDOM_MODIFIERS));
    this.bindWorld(new World({ seed: this.seed, count: COMPETITORS - 1, humanId: -1, modifier }));
  }

  startMatch(): void {
    this.results.close();
    this.shop.close();
    this.menu.show(false);
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    const relic = this.profile.pendingRelic;
    this.profile.pendingRelic = null;
    this.persist();
    const firstMatch = !this.profile.tutorialDone;
    if (firstMatch) this.coach.start();
    else this.coach.stop();
    this.match = new Match({
      seed: this.seed,
      count: COMPETITORS,
      humanId: 0,
      humanSchool: this.profile.school,
      humanSkin: this.profile.skin,
      relic,
      // First match: softer bots and a few seconds of grace to learn the controls.
      botSkill: firstMatch ? [0.45, 0.7] : botSkillRange(this.profile.trophies),
      humanGrace: firstMatch ? 12 : 0,
    });
    this.startRound();
    if (relic) this.hud.showBanner(RELICS[relic].name.toUpperCase(), RELICS[relic].text, 2.4, 'win');
  }

  private startRound(): void {
    const m = this.match!;
    // Gameplay owns the keyboard: drop focus from any UI element.
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.state = 'round';
    this.fastForward = false;
    this.view.rig.orbit = false;
    this.hud.setVisible(this.opts.hud);
    this.view.showLabels = true;
    this.bindWorld(m.createWorld());
    if (this.coach.isActive) this.coach.roundStart(this.world);
    audio.setMood('fight');
    this.hud.setMatchInfo(m.currentRound, m.rounds, m.roster[m.humanId]!.gold);
    this.syncGameplayEvent();
  }

  private bindWorld(w: World): void {
    this.world = w;
    this.view.attach(w);
    this.hud.attach(w);
    this.roundOverAt = -1;
    this.highlights.reset();
    this.slow.left = 0;
    this.hitstop = 0;
    this.view.setHighlight(false);
  }

  private onRoundEnd(winnerId: number): void {
    const w = this.world;
    this.roundOverAt = w.time;
    if (!this.match) return;
    this.state = 'roundEnd';
    this.fastForward = false;
    this.syncGameplayEvent();
    const me = w.warlocks[w.humanId]!;
    const m = this.match;
    const last = m.currentRound === m.rounds;
    if (winnerId === w.humanId) {
      this.hud.showBanner('ROUND WON!', `${me.kills} knockout${me.kills === 1 ? '' : 's'}`, ROUND_END_GAP, 'win');
      platform.happytime();
    } else {
      const winner = w.warlocks[winnerId];
      this.hud.showBanner(`#${me.placement} PLACE`, winner ? `${winner.name} wins ${last ? 'the final round' : 'the round'}` : 'Round over', ROUND_END_GAP, 'bad');
    }
  }

  /** Round-end banner finished: score it, then shop or results. */
  private afterRoundEnd(): void {
    const m = this.match!;
    m.finishRound(this.world);
    m.botsShop();
    this.hud.setVisible(false);
    this.view.showLabels = false;
    this.view.rig.orbit = true;
    audio.setMood('shop');
    if (m.isOver) {
      this.state = 'results';
      const me = m.roster[m.humanId]!;
      const place = m.standings().indexOf(me) + 1;
      const award = awardMatch(this.profile, place, me.kills, m.roster.length);
      if (this.coach.isActive) this.finishTutorial();
      this.persist();
      this.results.open(m, award, this.profile);
      audio.play(place <= 3 ? 'victory' : 'defeat');
      if (m.champion.isHuman || award.rankUp) platform.happytime();
    } else {
      this.state = 'shop';
      void this.maybeMidgameAd().then(() => {
        if (this.state === 'shop') this.shop.open(m, this.coach.isActive && m.round === 1);
      });
    }
    this.syncGameplayEvent();
  }

  /**
   * Natural break for a CrazyGames midgame ad (after rounds 2 and 4).
   * Phase 4 wires this to platform.requestAd('midgame'); until then it resolves immediately.
   */
  private async maybeMidgameAd(): Promise<void> {
    const m = this.match;
    if (!m || (m.round !== 2 && m.round !== 4)) return;
    await platform.requestAd('midgame');
  }

  /** Rewarded ad → pick one of three starting relics for the next match. */
  private async claimRelic(): Promise<void> {
    if (this.claimingRelic || this.profile.pendingRelic || this.state !== 'menu') return;
    this.claimingRelic = true;
    try {
      const ok = await platform.requestAd('rewarded');
      if (ok && this.state === 'menu') this.relics.open(rollRelicOffer(new Rng((Date.now() ^ this.seed) >>> 0)));
    } finally {
      this.claimingRelic = false;
    }
  }

  private openWardrobe(): void {
    this.wardrobe.open(this.profile, this.portraits.render(SKIN_IDS, 0));
  }

  private persist(): void {
    saveProfile(this.profile);
    if (this.state === 'menu') this.menu.render(this.profile, platform.adsAvailable);
  }

  private buy(item: ShopItem): boolean {
    const m = this.match;
    if (!m || this.state !== 'shop') return false;
    const ok = m.buy(m.humanId, item);
    audio.play(ok ? 'buy' : 'deny');
    if (ok) this.shop.refresh();
    return ok;
  }

  private closeShop(): void {
    if (this.state !== 'shop') return;
    this.shop.close();
    this.startRound();
  }

  private skipRound(): void {
    if (this.state === 'round' && this.world.humanId >= 0 && !this.world.warlocks[this.world.humanId]!.alive) this.fastForward = true;
  }

  private setPaused(p: boolean, silent = false): void {
    this.userPaused = p;
    if (p) this.pause.open();
    else this.pause.close();
    if (!silent) this.syncGameplayEvent();
    this.last = performance.now();
  }

  /** gameplayStart only while a round is actively being played and nothing is covering it. */
  private syncGameplayEvent(): void {
    const playing = this.state === 'round' && !this.userPaused && !this.hidden && !this.adPaused;
    if (playing) platform.gameplayStart();
    else platform.gameplayStop();
  }

  // ---------------------------------------------------------------- loop

  private resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.view.resize(w, h);
  }

  start(): void {
    this.last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.hidden && !this.adPaused && !this.userPaused) this.frame(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private get simulating(): boolean {
    return this.state !== 'shop' && this.state !== 'results';
  }

  /** Advance simulation + presentation by real time dt. */
  frame(dt: number, draw = true): void {
    this.clock += dt;
    const scale = this.timeScale * (this.fastForward ? FAST_FORWARD : 1) * this.effectScale(dt);
    audio.listenerX = this.view.rig.focusX;
    audio.listenerZ = this.view.rig.focusZ;
    if (this.simulating) {
      this.acc += dt * scale;
      const maxSteps = this.fastForward ? MAX_STEPS * FAST_FORWARD : MAX_STEPS;
      let steps = 0;
      while (this.acc >= DT && steps < maxSteps && this.simulating) {
        this.step();
        this.acc -= DT;
        steps++;
      }
      if (steps === maxSteps) this.acc = 0;
    }
    this.hud.update(this.world, dt);
    if (this.state === 'round') this.coach.update(this.world, dt);
    else this.coach.update(this.world, 0);
    this.view.render(Math.min(1, this.acc / DT), this.simulating ? dt * scale : dt * 0.35, draw, dt);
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
      this.view.setAim(this.playerInput.aimX, this.playerInput.aimY);
    }
    w.step(this.inputMap);
    const events = w.drainEvents();
    if (w.phase === 'countdown' && this.state === 'round') {
      const c = Math.ceil(w.fightStart - w.time);
      if (c !== this.lastCountdown && c > 0) audio.play('countdown');
      this.lastCountdown = c;
    }
    if (events.length) {
      if (!this.fastForward) this.playEventSounds(events, w);
      this.view.handleEvents(events);
      this.hud.handleEvents(events, w);
      if (this.match) this.coach.onEvents(events, w);
      for (const e of events) {
        if (e.type === 'roundEnd') this.onRoundEnd(e.winnerId);
        if (e.type === 'hit' && w.humanId >= 0 && (e.targetId === w.humanId || e.sourceId === w.humanId) && e.impulse >= 16) {
          this.hitstop = Math.max(this.hitstop, Math.min(0.09, 0.03 + e.impulse * 0.002));
        }
      }
      if (!this.fastForward) {
        const hl = this.highlights.consume(events, w);
        if (hl) this.startSlowmo(hl);
      }
    }
    if (this.roundOverAt >= 0) {
      const since = w.time - this.roundOverAt;
      if (this.state === 'roundEnd' && since > ROUND_END_GAP) this.afterRoundEnd();
      else if (!this.match && since > ATTRACT_GAP) this.newAttractWorld();
    }
  }

  /** True while a slow-motion highlight is playing (debug / QA). */
  get inSlowmo(): boolean {
    return this.slow.left > 0;
  }

  private startSlowmo(h: Highlight): void {
    this.slow = { left: h.duration, total: h.duration, scale: h.scale };
    this.view.setHighlight(true, h.x, h.y);
    this.hud.showHighlight(h.title, h.duration + 0.4);
    audio.play('highlight', h.x, h.y);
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
      audio.setSlowmo(this.slow.left > 0 ? w : 0);
      if (this.slow.left <= 0) this.view.setHighlight(false);
    }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      k *= 0.05;
    }
    return k;
  }

  /** Debug/QA: simulate (without drawing) until the round is scored and the shop/results open. */
  skipToNextScreen(maxSeconds = 150): void {
    for (let t = 0; t < maxSeconds && this.simulating; t += 1 / 30) this.frame(1 / 30, false);
    for (let i = 0; i < 20; i++) this.frame(1 / 30, false);
    this.frame(1 / 30, true);
  }

  /** Debug/QA: buy for the human. */
  debugBuy(item: ShopItem): boolean {
    return this.buy(item);
  }

  /** Debug/QA: continue from the shop. */
  debugNext(): void {
    this.closeShop();
  }

  private setupAudio(): void {
    audio.setVolumes(this.settings.music, this.settings.sfx);
    const unlock = () => {
      audio.unlock();
      audio.setMuted('platform', platform.platformMuted);
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    platform.onMuteChange = (m) => audio.setMuted('platform', m);
    // UI click feedback (purchases play their own sound).
    document.addEventListener('click', (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('button') && !t.closest('.btn-buy')) audio.play('click');
    });
  }

  private applySettings(s: Settings): void {
    const qualityChanged = s.quality !== this.settings.quality;
    this.settings = s;
    saveSettings(s);
    audio.setVolumes(s.music, s.sfx);
    if (qualityChanged && !this.opts.quality) {
      this.autoQuality = s.quality === 'auto';
      this.view.renderer.setQuality(s.quality === 'auto' ? 'high' : s.quality);
      this.resize();
    }
  }

  /** Map simulation events to positional sound effects. Attract mode plays quieter. */
  private playEventSounds(events: readonly GameEvent[], w: World): void {
    const vol = this.state === 'menu' ? 0.3 : 1;
    const p = (n: SfxName, x?: number, z?: number, k = 1) => audio.play(n, x, z, k * vol);
    for (const e of events) {
      switch (e.type) {
        case 'cast':
          if (e.spell !== 'blink') p(e.spell, e.x, e.y);
          break;
        case 'blink':
          p('blink', e.toX, e.toY);
          break;
        case 'hit':
          if (e.cause === 'hook') p('hookHit', e.x, e.y);
          else if (e.cause === 'slam') p('slam', e.x, e.y, Math.min(1.2, e.impulse / 12));
          else p('hit', e.x, e.y, Math.min(1.4, 0.5 + e.impulse / 25) * (e.targetId === w.humanId ? 1.3 : 1));
          break;
        case 'projectileEnd':
          if (e.reason === 'blocked') p('blocked', e.x, e.y);
          else if (e.reason !== 'expire' && e.kind !== 'hook') p('explode', e.x, e.y, 0.8);
          break;
        case 'reflect':
          p('reflect', e.x, e.y);
          break;
        case 'lavaEnter':
          p('lava', e.x, e.y);
          break;
        case 'death':
          p('death', e.x, e.y, e.id === w.humanId ? 1.4 : 1);
          break;
        case 'ringWarn':
          p('ringWarn');
          break;
        case 'ringCollapse':
          p('collapse');
          break;
        case 'runeSpawn':
          p('runeSpawn', e.x, e.y);
          break;
        case 'runePickup':
          p('rune', e.x, e.y, e.id === w.humanId ? 1.3 : 0.6);
          break;
        case 'meteorWarn':
          p('meteorFall', e.x, e.y, 0.8);
          break;
        case 'meteorImpact':
          p('meteorImpact', e.x, e.y);
          break;
        case 'roundStart':
          p('roundStart');
          break;
        default:
          break;
      }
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
