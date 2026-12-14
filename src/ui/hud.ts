import type { GameEvent } from '../core/events';
import { MATCH, RUNES, WARLOCK, ROUND } from '../core/config';
import type { RuneKind, SpellId } from '../core/types';
import { SPELL_KEY_LABEL } from '../input/Input';

export const SPELL_NAMES: Record<SpellId, string> = {
  fireball: 'Fireball',
  hook: 'Grip Hook',
  blink: 'Blink',
  homing: 'Seeker',
  charge: 'Shield Rush',
  wall: 'Mirror Wall',
};
const RUNE_NAMES: Record<RuneKind, string> = { haste: 'HASTE', power: 'POWER', ward: 'WARD', heal: 'HEAL' };
const BUFF_MAX: Record<'haste' | 'power' | 'ward', number> = {
  haste: RUNES.haste.duration,
  power: RUNES.power.duration,
  ward: RUNES.ward.duration,
};
import type { World } from '../core/world';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

interface SpellSlot {
  root: HTMLDivElement;
  sweep: HTMLDivElement;
  num: HTMLDivElement;
}

/** DOM HUD overlay: player HP, spell cooldowns, alive counter, timer, kill feed, banners. */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLDivElement;
  private readonly kbText: HTMLDivElement;
  private readonly alive: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly feed: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly bannerSub: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly bottom: HTMLDivElement;
  private readonly spells: HTMLDivElement;
  private slots = new Map<SpellId, SpellSlot>();
  private readonly buffs: HTMLDivElement;
  private readonly buffEls: Record<'haste' | 'power' | 'ward', HTMLDivElement>;
  private readonly highlight: HTMLDivElement;
  private highlightUntil = 0;
  private bannerUntil = 0;
  private toastUntil = 0;
  private lastCount = -1;
  private now = 0;
  private readonly roundPill: HTMLDivElement;
  private readonly goldPill: HTMLDivElement;
  private readonly skip: HTMLButtonElement;
  private gold = 0;
  private names: string[] = [];
  private colors: string[] = [];

  constructor(parent: HTMLElement, private readonly colorOf: (i: number) => string, onSkip: () => void = () => {}) {
    this.root = el('div', 'hud');
    const top = el('div', 'hud-top');
    this.alive = el('div', 'hud-alive');
    this.timer = el('div', 'hud-timer');
    this.roundPill = el('div', 'hud-round');
    this.goldPill = el('div', 'hud-gold');
    top.append(this.roundPill, this.alive, this.timer, this.goldPill);
    this.skip = el('button', 'hud-skip', 'SKIP ROUND ▸');
    this.skip.addEventListener('click', (e) => {
      e.stopPropagation();
      onSkip();
      this.skip.classList.remove('show');
    });

    this.feed = el('div', 'hud-feed');

    const center = el('div', 'hud-center');
    this.banner = el('div', 'hud-banner');
    this.bannerSub = el('div', 'hud-banner-sub');
    center.append(this.banner, this.bannerSub);

    this.toast = el('div', 'hud-toast');

    this.bottom = el('div', 'hud-bottom');
    const hp = el('div', 'hud-hp');
    this.hpFill = el('div', 'hud-hp-fill');
    this.hpText = el('div', 'hud-hp-text');
    hp.append(this.hpFill, this.hpText);
    this.kbText = el('div', 'hud-kb');
    this.spells = el('div', 'hud-spells');
    this.buffs = el('div', 'hud-buffs');
    const mk = (k: 'haste' | 'power' | 'ward') => {
      const b = el('div', `buff buff-${k}`);
      b.append(el('span', 'buff-name', RUNE_NAMES[k]), el('i'));
      this.buffs.appendChild(b);
      return b;
    };
    this.buffEls = { haste: mk('haste'), power: mk('power'), ward: mk('ward') };
    const hpRow = el('div', 'hud-hp-row');
    hpRow.append(hp, this.kbText);
    this.bottom.append(this.buffs, hpRow, this.spells);

    this.highlight = el('div', 'hud-highlight');

    this.root.append(top, this.feed, center, this.toast, this.highlight, this.bottom, this.skip);
    parent.appendChild(this.root);
  }

  showHighlight(title: string, seconds: number): void {
    this.highlight.textContent = title;
    this.highlight.className = 'hud-highlight';
    void this.highlight.offsetWidth; // restart animation
    this.highlight.className = 'hud-highlight show';
    this.highlightUntil = this.now + seconds;
  }

  private makeSlot(id: string, key: string, label: string): SpellSlot {
    const root = el('div', `spell spell-${id}`);
    const icon = el('div', 'spell-icon');
    const sweep = el('div', 'spell-sweep');
    const num = el('div', 'spell-num');
    const k = el('div', 'spell-key', key);
    const name = el('div', 'spell-name', label);
    icon.append(sweep, num);
    root.append(icon, k, name);
    return { root, sweep, num };
  }

  /** Match context for the top bar (hidden in attract mode until set). */
  setMatchInfo(round: number, rounds: number, gold: number): void {
    this.roundPill.textContent = `ROUND ${round}/${rounds}`;
    this.gold = gold;
    this.goldPill.textContent = `${gold} G`;
    this.roundPill.style.display = '';
    this.goldPill.style.display = '';
  }

  private addGold(n: number): void {
    this.gold += n;
    this.goldPill.textContent = `${this.gold} G`;
    this.goldPill.classList.remove('bump');
    void this.goldPill.offsetWidth;
    this.goldPill.classList.add('bump');
  }

  attach(world: World): void {
    this.roundPill.style.display = 'none';
    this.bottom.style.opacity = '1';
    this.goldPill.style.display = 'none';
    this.skip.classList.remove('show');
    this.names = world.warlocks.map((w) => w.name);
    this.colors = world.warlocks.map((w) => this.colorOf(w.colorIndex));
    this.feed.replaceChildren();
    this.bottom.style.display = world.humanId >= 0 ? '' : 'none';
    this.spells.replaceChildren();
    this.slots.clear();
    const me = world.humanId >= 0 ? world.warlocks[world.humanId] : undefined;
    if (me) {
      for (const s of me.loadout) {
        const slot = this.makeSlot(s, SPELL_KEY_LABEL[s], SPELL_NAMES[s]);
        const lv = me.levels[s];
        const total = lv.cd + lv.power + lv.range;
        if (total > 0) {
          const pips = el('div', 'spell-pips', '◆'.repeat(Math.min(9, total)));
          pips.title = `Cooldown ${lv.cd} · Power ${lv.power} · Range ${lv.range}`;
          slot.root.querySelector('.spell-icon')!.appendChild(pips);
        }
        this.slots.set(s, slot);
        this.spells.appendChild(slot.root);
      }
    }
    this.highlight.className = 'hud-highlight';
    this.hideBanner();
    this.lastCount = -1;
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
  }

  showBanner(text: string, sub = '', seconds = 0, cls = ''): void {
    this.banner.textContent = text;
    this.bannerSub.textContent = sub;
    this.banner.className = 'hud-banner show ' + cls;
    this.bannerSub.className = 'hud-banner-sub' + (sub ? ' show' : '');
    this.bannerUntil = seconds > 0 ? this.now + seconds : Infinity;
  }

  hideBanner(): void {
    this.banner.className = 'hud-banner';
    this.bannerSub.className = 'hud-banner-sub';
    this.bannerUntil = 0;
  }

  private showToast(text: string, seconds: number): void {
    this.toast.textContent = text;
    this.toast.className = 'hud-toast show';
    this.toastUntil = this.now + seconds;
  }

  handleEvents(events: readonly GameEvent[], world: World): void {
    for (const e of events) {
      if (e.type === 'roundStart') this.showBanner('BRAWL!', '', 0.9, 'pop');
      if (e.type === 'roundEnd') this.skip.classList.remove('show');
      if (e.type === 'runePickup' && e.id === world.humanId && this.goldPill.style.display !== 'none') this.addGold(MATCH.goldPerRune);
      if (e.type === 'runePickup' && e.id === world.humanId) {
        this.showToast(`${RUNE_NAMES[e.kind]} RUNE!`, 1.4);
        this.toast.classList.add(`rune-${e.kind}`);
      }
      if (e.type === 'ringWarn') this.showToast(e.ring === 1 ? 'THE LAST RING CRUMBLES!' : 'THE OUTER RING CRUMBLES!', 2.6);
      if (e.type === 'death') {
        const row = el('div', 'feed-row');
        const victim = el('span', 'feed-name', this.names[e.id] ?? '?');
        victim.style.color = this.colors[e.id] ?? '#fff';
        if (e.killerId >= 0) {
          const killer = el('span', 'feed-name', this.names[e.killerId] ?? '?');
          killer.style.color = this.colors[e.killerId] ?? '#fff';
          row.append(killer, el('span', 'feed-verb', e.cause === 'lava' ? ' melted ' : ' blasted '), victim);
        } else {
          row.append(victim, el('span', 'feed-verb', e.cause === 'lava' ? ' fell into the lava' : ' was blasted'));
        }
        if (e.killerId >= 0 && e.killerId === world.humanId) row.classList.add('mine');
        this.feed.prepend(row);
        while (this.feed.children.length > 5) this.feed.lastChild!.remove();
        setTimeout(() => row.classList.add('fade'), 4500);
        if (e.id === world.humanId) {
          const place = world.warlocks[e.id]!.placement;
          this.showBanner('ELIMINATED', `#${place} of ${world.warlocks.length}`, 2.8, 'bad');
          this.skip.classList.add('show');
        } else if (e.killerId === world.humanId && world.humanId >= 0) {
          this.showToast(`${e.cause === 'lava' ? 'KNOCKOUT!' : 'BLASTED!'}  +${MATCH.goldPerKill} G`, 1.2);
          if (this.goldPill.style.display !== 'none') this.addGold(MATCH.goldPerKill);
        }
      }
    }
  }

  update(world: World, dt: number): void {
    this.now += dt;
    if (this.now > this.bannerUntil) this.hideBanner();
    if (this.now > this.toastUntil) this.toast.className = 'hud-toast';
    if (this.now > this.highlightUntil) this.highlight.classList.remove('show');

    const n = world.aliveCount;
    if (n !== this.lastCount) {
      this.lastCount = n;
      this.alive.textContent = `${n} / ${world.warlocks.length} ALIVE`;
    }
    if (world.phase === 'countdown') {
      const c = Math.ceil(world.fightStart - world.time);
      this.timer.textContent = '';
      if (c > 0) this.showBanner(String(c), 'Knock rivals into the lava!', 0.3, 'count');
    } else {
      const left = Math.max(0, ROUND.duration - world.fightTime);
      this.timer.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      this.timer.classList.toggle('low', left < 10);
    }

    const me = world.humanId >= 0 ? world.warlocks[world.humanId] : undefined;
    if (me) {
      const hp = Math.max(0, me.hp);
      this.hpFill.style.width = `${(hp / WARLOCK.maxHp) * 100}%`;
      this.hpFill.classList.toggle('low', hp < 35);
      this.hpText.textContent = `${Math.ceil(hp)}`;
      const kb = Math.round(me.damageTaken * WARLOCK.knockbackScale * 100);
      this.kbText.textContent = `+${kb}% KNOCKBACK`;
      this.kbText.classList.toggle('hot', kb >= 40);
      this.bottom.classList.toggle('burning', me.inLava);
      for (const [s, slot] of this.slots) this.setSlot(slot, me.cooldowns[s], world.spellStats(me, s).cooldown);
      for (const k of ['haste', 'power', 'ward'] as const) {
        const left = me.buffs[k];
        const b = this.buffEls[k];
        b.classList.toggle('on', left > 0);
        if (left > 0) (b.lastChild as HTMLElement).style.width = `${(left / BUFF_MAX[k]) * 100}%`;
      }
      this.bottom.style.opacity = me.alive ? '1' : '0.25';
    }
  }

  private setSlot(s: SpellSlot, cd: number, max: number): void {
    const f = Math.max(0, Math.min(1, cd / max));
    s.sweep.style.background = f > 0 ? `conic-gradient(rgba(0,0,0,0.72) ${f * 360}deg, transparent 0deg)` : 'transparent';
    s.num.textContent = cd > 0.05 && max > 2 ? cd.toFixed(cd < 1 ? 1 : 0) : '';
    s.root.classList.toggle('ready', f <= 0);
  }
}

/** Title / start screen shown over the attract-mode match. */
export class MenuScreen {
  readonly root: HTMLDivElement;
  constructor(parent: HTMLElement, onPlay: () => void) {
    this.root = el('div', 'menu');
    const title = el('div', 'menu-title');
    title.innerHTML = '<span>WARLOCK</span><span>BRAWL</span>';
    const tag = el('div', 'menu-tag', 'Blast rivals into the lava. Be the last warlock floating.');
    const play = el('button', 'menu-play', 'PLAY');
    play.addEventListener('click', (e) => {
      e.stopPropagation();
      onPlay();
    });
    const controls = el('div', 'menu-controls');
    controls.innerHTML =
      '<div><b>WASD</b> Move</div><div><b>LMB</b> Fireball</div><div><b>RMB</b> Hook</div><div><b>SPACE</b> Blink</div>' +
      '<div><b>Q</b> Seeker</div><div><b>E</b> Shield Rush</div><div><b>R</b> Mirror Wall</div>';
    this.root.append(title, tag, play, controls);
    parent.appendChild(this.root);
  }
  show(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }
}
