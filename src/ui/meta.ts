import { RANKS, rankIndex, rankOf, rankProgress, SCHOOL_IDS, SCHOOLS, SKIN_IDS, SKINS, type SchoolId, type SkinId } from '../core/meta';
import { isSchoolUnlocked, skinBlockReason, type Profile } from '../core/profile';
import { RELICS, type RelicId } from '../core/relics';
import { BRAND } from '../brand';
import { button, el } from './dom';
import { SPELL_NAMES } from './hud';

export const RANK_COLORS: Record<string, string> = {
  bronze: '#d08a4a', silver: '#d4dce8', gold: '#ffd24a', platinum: '#6ae8d4', diamond: '#7ab8ff', archmage: '#d47aff',
};
export const SCHOOL_COLORS: Record<SchoolId, string> = { pyro: '#ff7a2a', gale: '#5affd8', arcane: '#c07aff', bulwark: '#ffd25a' };

export function rankBadge(trophies: number, compact = false): HTMLElement {
  const r = rankOf(trophies);
  const i = rankIndex(trophies);
  const next = RANKS[i + 1];
  const b = el('div', 'rank-badge' + (compact ? ' compact' : ''));
  b.style.setProperty('--rc', RANK_COLORS[r.id] ?? '#fff');
  const emblem = el('div', 'rank-emblem', String(i + 1));
  const info = el('div', 'rank-info');
  info.append(el('div', 'rank-name', r.name.toUpperCase()), el('div', 'rank-trophies', `${trophies} trophies`));
  const bar = el('div', 'rank-bar');
  const fill = el('i');
  fill.style.width = `${Math.round(rankProgress(trophies) * 100)}%`;
  bar.appendChild(fill);
  info.append(bar, el('div', 'rank-next', next ? `${next.min - trophies} to ${next.name}` : 'Max rank'));
  b.append(emblem, info);
  return b;
}

export interface MenuActions {
  play(): void;
  schools(): void;
  wardrobe(): void;
  relic(): void;
  settings(): void;
}

/** Title screen over the attract-mode brawl: play, rank, essence, school, wardrobe, relic. */
export class MenuScreen {
  readonly root: HTMLDivElement;
  private readonly top: HTMLDivElement;
  private readonly row: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly actions: MenuActions) {
    this.root = el('div', 'menu');
    this.top = el('div', 'menu-topbar');
    const title = el('div', 'menu-title');
    title.append(el('span', undefined, BRAND.logoTop), el('span', undefined, BRAND.logoBottom));
    const tag = el('div', 'menu-tag', BRAND.tagline);
    const play = button('menu-play', 'PLAY', () => actions.play());
    this.row = el('div', 'menu-row');
    const controls = el('div', 'menu-controls');
    controls.innerHTML =
      '<div><b>WASD</b> Move</div><div><b>LMB</b> Fireball</div><div><b>RMB</b> Hook</div><div><b>SPACE</b> Blink</div>' +
      '<div><b>Q</b> Seeker</div><div><b>E</b> Shield Rush</div><div><b>R</b> Mirror Wall</div><div><b>ESC</b> Pause</div>';
    this.root.append(this.top, title, tag, play, this.row, controls);
    parent.appendChild(this.root);
  }

  render(p: Profile, adsAvailable: boolean): void {
    this.top.replaceChildren();
    const ess = el('div', 'essence-pill', `◆ ${p.essence} Essence`);
    const right = el('div', 'menu-topright');
    right.append(ess, button('btn btn-close gear', '⚙', () => this.actions.settings()));
    this.top.append(rankBadge(p.trophies), right);
    this.row.replaceChildren();
    const school = SCHOOLS[p.school];
    const sb = button('menu-sub', '', () => this.actions.schools());
    sb.innerHTML = `<small>SCHOOL</small>${school.name}`;
    sb.style.setProperty('--ac', SCHOOL_COLORS[p.school]);
    const wb = button('menu-sub', '', () => this.actions.wardrobe());
    wb.innerHTML = `<small>WARDROBE</small>${SKINS[p.skin].name}`;
    const rb = button('menu-sub relic-btn', '', () => this.actions.relic());
    if (p.pendingRelic) {
      const r = RELICS[p.pendingRelic];
      rb.innerHTML = `<small>RELIC READY</small>${r.name}`;
      rb.style.setProperty('--ac', r.color);
      rb.disabled = true;
    } else {
      rb.innerHTML = `<small>FREE RELIC</small>${adsAvailable ? '▶ Watch ad' : 'Unavailable'}`;
      rb.disabled = !adsAvailable;
    }
    this.row.append(sb, wb, rb);
  }

  show(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }
}

/** Generic modal with a title, body and close button. */
abstract class Modal {
  readonly root: HTMLDivElement;
  protected readonly body: HTMLDivElement;
  protected readonly head: HTMLDivElement;
  constructor(parent: HTMLElement, cls: string, title: string, onClose: () => void) {
    this.root = el('div', `screen ${cls} hidden`);
    const panel = el('div', 'panel modal-panel');
    this.head = el('div', 'modal-head');
    this.head.append(el('div', 'modal-title', title), button('btn btn-close', '✕', onClose));
    this.body = el('div', 'modal-body');
    panel.append(this.head, this.body);
    this.root.appendChild(panel);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) onClose();
    });
    parent.appendChild(this.root);
  }
  close(): void {
    this.root.classList.add('hidden');
  }
  protected show(): void {
    this.root.classList.remove('hidden');
  }
}

export class SchoolsScreen extends Modal {
  constructor(parent: HTMLElement, private readonly onPick: (id: SchoolId) => void, onClose: () => void) {
    super(parent, 'schools', 'SPELL SCHOOLS', onClose);
  }
  open(p: Profile): void {
    this.body.replaceChildren();
    const grid = el('div', 'school-grid');
    for (const id of SCHOOL_IDS) {
      const s = SCHOOLS[id];
      const unlocked = isSchoolUnlocked(p, id);
      const card = el('div', 'school-card' + (p.school === id ? ' selected' : '') + (unlocked ? '' : ' locked'));
      card.style.setProperty('--ac', SCHOOL_COLORS[id]);
      card.append(el('div', 'school-sigil'), el('div', 'school-name', s.name), el('div', 'school-blurb', s.blurb));
      const kit = el('div', 'school-kit');
      const spells = ['Fireball', 'Blink', ...(s.spell ? [SPELL_NAMES[s.spell]] : [])];
      kit.textContent = spells.join(' · ');
      card.append(kit, el('div', 'school-passive', s.passiveText));
      const label = !unlocked ? `🔒 ${RANKS[s.rank]!.name} rank` : p.school === id ? 'SELECTED' : 'SELECT';
      const b = button('btn btn-buy', label, () => this.onPick(id));
      b.disabled = !unlocked || p.school === id;
      card.append(b);
      grid.appendChild(card);
    }
    this.body.appendChild(grid);
    this.show();
  }
}

export class WardrobeScreen extends Modal {
  private readonly ess: HTMLDivElement;
  constructor(parent: HTMLElement, private readonly onPick: (id: SkinId) => void, onClose: () => void) {
    super(parent, 'wardrobe', 'WARDROBE', onClose);
    this.ess = el('div', 'essence-pill');
    this.head.insertBefore(this.ess, this.head.lastChild);
  }
  open(p: Profile, portraits: Map<SkinId, string>): void {
    this.ess.textContent = `◆ ${p.essence}`;
    this.body.replaceChildren();
    const grid = el('div', 'skin-grid');
    for (const id of SKIN_IDS) {
      const s = SKINS[id];
      const owned = p.ownedSkins.includes(id);
      const reason = skinBlockReason(p, id);
      const card = el('div', 'skin-card' + (p.skin === id ? ' selected' : '') + (owned ? ' owned' : ''));
      const img = el('img', 'skin-img');
      img.src = portraits.get(id) ?? '';
      img.alt = s.name;
      card.append(img, el('div', 'skin-name', s.name));
      let label: string;
      if (p.skin === id) label = 'EQUIPPED';
      else if (owned) label = 'EQUIP';
      else if (reason && reason.endsWith('rank')) label = `🔒 ${reason}`;
      else label = `◆ ${s.price}`;
      const b = button('btn btn-buy', label, () => this.onPick(id));
      b.disabled = p.skin === id || (!owned && reason !== null);
      card.append(b);
      grid.appendChild(card);
    }
    this.body.appendChild(grid);
    this.show();
  }
}

export class RelicScreen extends Modal {
  constructor(parent: HTMLElement, private readonly onPick: (id: RelicId) => void, onClose: () => void) {
    super(parent, 'relics', 'CHOOSE A STARTING RELIC', onClose);
  }
  open(offer: RelicId[]): void {
    this.body.replaceChildren();
    const grid = el('div', 'relic-grid');
    for (const id of offer) {
      const r = RELICS[id];
      const card = button('relic-card', '', () => this.onPick(id));
      card.style.setProperty('--ac', r.color);
      card.append(el('div', 'relic-gem'), el('div', 'relic-name', r.name), el('div', 'relic-text', r.text));
      grid.appendChild(card);
    }
    this.body.append(el('div', 'modal-hint', 'Your relic applies to your next match.'), grid);
    this.show();
  }
}
