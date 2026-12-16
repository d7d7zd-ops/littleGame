import { SHOP } from '../core/config';
import type { Competitor, Match } from '../core/match';
import { SPELL_IDS, type SpellId } from '../core/types';
import { priceOf, scaledSpell, STARTER_SPELLS, UPGRADE_TRACKS, trackLabel, type ShopItem, type UpgradeTrack } from '../core/upgrades';
import { button, el } from './dom';
import { MODIFIERS } from '../core/modifiers';
import { SPELL_NAMES } from './hud';
import { SPELL_KEY_LABEL } from '../input/Input';

const SPELL_DESC: Record<SpellId, string> = {
  fireball: 'Fast blast with heavy knockback.',
  hook: 'Chain that yanks a rival toward you.',
  blink: 'Short teleport. Sheds knockback — your lifeline.',
  homing: 'Slow orb that curves after its target.',
  charge: 'Unstoppable dash that blocks shots and bowls over the first rival hit.',
  wall: 'Barrier that reflects enemy projectiles back.',
};

function statDelta(spell: SpellId, track: UpgradeTrack, c: Competitor): string {
  const lv = c.levels[spell];
  const a = scaledSpell(spell, lv) as Record<string, number>;
  const b = scaledSpell(spell, { ...lv, [track]: lv[track] + 1 }) as Record<string, number>;
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  if (track === 'cd') return `Cooldown ${f(a.cooldown!)}s → ${f(b.cooldown!)}s`;
  if (track === 'power') {
    if ('knockback' in a) return `Knockback ${f(a.knockback!)} → ${f(b.knockback!)}`;
    if ('pull' in a) return `Pull ${f(a.pull!)} → ${f(b.pull!)}`;
    return 'Power +12%';
  }
  if ('range' in a) return `Range ${f(a.range!)}m → ${f(b.range!)}m`;
  if ('length' in a) return `Wall length ${f(a.length!)}m → ${f(b.length!)}m`;
  if ('speed' in a) return `Dash speed ${f(a.speed!)} → ${f(b.speed!)}`;
  return 'Range +15%';
}

/** Between-round shop: unlock spells, buy cooldown / power / range upgrades, view standings. */
export class ShopScreen {
  readonly root: HTMLDivElement;
  private match: Match | null = null;

  constructor(
    parent: HTMLElement,
    private readonly colorOf: (i: number) => string,
    private readonly onBuy: (item: ShopItem) => boolean,
    private readonly onNext: () => void,
  ) {
    this.root = el('div', 'screen shop hidden');
    parent.appendChild(this.root);
  }

  private tip = false;

  open(m: Match, tip = false): void {
    this.match = m;
    this.tip = tip;
    this.refresh();
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  refresh(): void {
    const m = this.match;
    if (!m) return;
    const me = m.roster[m.humanId]!;
    this.root.replaceChildren();
    const panel = el('div', 'panel shop-panel');

    // Header
    const head = el('div', 'shop-head');
    const left = el('div');
    left.append(el('div', 'shop-title', `ROUND ${m.round} COMPLETE`));
    const sub = el('div', 'shop-sub');
    sub.innerHTML = `You placed <b>#${me.lastPlacement}</b> · <b>+${me.lastPoints}</b> pts · <b>+${me.lastGold}</b> gold`;
    left.append(sub);
    const gold = el('div', 'shop-gold', `${me.gold} G`);
    head.append(left, gold);

    // Spell cards
    const cards = el('div', 'shop-cards');
    const order = [...STARTER_SPELLS, ...SPELL_IDS.filter((s) => !STARTER_SPELLS.includes(s))];
    for (const s of order) cards.appendChild(this.card(s, me, m));

    // Standings
    const table = el('div', 'standings');
    table.append(el('div', 'standings-title', 'STANDINGS'));
    m.standings().forEach((c, i) => {
      const row = el('div', 'standings-row' + (c.isHuman ? ' me' : ''));
      const dot = el('i', 'dot');
      dot.style.background = this.colorOf(c.colorIndex);
      row.append(el('span', 'rank', `${i + 1}`), dot, el('span', 'name', c.name), el('span', 'delta', `+${c.lastPoints}`), el('span', 'pts', `${c.points}`));
      table.appendChild(row);
    });

    if (this.tip) {
      const t = el('div', 'shop-tip');
      t.innerHTML = '<b>TIP</b> Spend gold to <b>unlock new spells</b> (up to 4) and <b>upgrade</b> them. Unspent gold carries over to the next round.';
      panel.append(head, t);
    }
    const body = el('div', 'shop-body');
    body.append(cards, table);

    // Footer
    const foot = el('div', 'shop-foot');
    foot.append(el('div', 'slots', `Spell slots ${me.loadout.length}/${SHOP.maxSpells}`));
    const md = MODIFIERS[m.nextModifier];
    const next = el('div', 'next-mod');
    next.style.setProperty('--mc', md.color);
    next.append(el('span', 'next-mod-label', 'NEXT ROUND'), el('b', undefined, md.name), el('span', 'next-mod-text', md.text));
    foot.append(next);
    foot.append(button('btn btn-primary', `NEXT: ROUND ${m.round + 1}/${m.rounds} ▸`, () => this.onNext()));

    if (!this.tip) panel.append(head);
    panel.append(body, foot);
    this.root.appendChild(panel);
  }

  private card(s: SpellId, me: Competitor, m: Match): HTMLElement {
    const owned = me.loadout.includes(s);
    const card = el('div', `shop-card spell-${s}` + (owned ? ' owned' : ' locked'));
    const top = el('div', 'card-top');
    top.append(el('div', 'spell-icon'));
    const t = el('div', 'card-text');
    const name = el('div', 'card-name', SPELL_NAMES[s]);
    if (owned) name.append(el('span', 'card-key', SPELL_KEY_LABEL[s]));
    t.append(name, el('div', 'card-desc', SPELL_DESC[s]));
    top.append(t);
    card.append(top);

    if (!owned) {
      const item: ShopItem = { kind: 'unlock', spell: s };
      const reason = m.blockReason(me.id, item);
      const b = button('btn btn-buy unlock', reason && reason !== 'Need gold' ? reason.toUpperCase() : `UNLOCK · ${SHOP.unlockCost} G`, () => this.onBuy(item));
      b.disabled = reason !== null;
      card.append(b);
      return card;
    }
    for (const track of UPGRADE_TRACKS) {
      const item: ShopItem = { kind: 'upgrade', spell: s, track };
      const lv = me.levels[s][track];
      const row = el('div', 'up-row');
      row.title = lv < SHOP.maxLevel ? statDelta(s, track, me) : 'Maxed';
      row.append(el('span', 'up-name', trackLabel(track)));
      row.append(el('span', 'up-pips', '◆'.repeat(lv) + '◇'.repeat(SHOP.maxLevel - lv)));
      const price = priceOf(item, me.levels);
      const reason = m.blockReason(me.id, item);
      const b = button('btn btn-buy', price === null ? 'MAX' : `${price} G`, () => this.onBuy(item));
      b.disabled = reason !== null;
      row.append(b);
      card.append(row);
    }
    return card;
  }
}
