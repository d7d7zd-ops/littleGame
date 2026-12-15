import type { Match } from '../core/match';
import type { Profile, MatchAward } from '../core/profile';
import { rankBadge } from './meta';
import { button, el } from './dom';

/** End-of-match screen: champion, podium, your stats, play again. */
export class ResultsScreen {
  readonly root: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    private readonly colorOf: (i: number) => string,
    private readonly onAgain: () => void,
    private readonly onMenu: () => void,
  ) {
    this.root = el('div', 'screen results hidden');
    parent.appendChild(this.root);
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  open(m: Match, award?: MatchAward, profile?: Profile): void {
    const st = m.standings();
    const me = m.roster[m.humanId]!;
    const place = st.indexOf(me) + 1;
    this.root.replaceChildren();
    const panel = el('div', 'panel results-panel');

    const won = place === 1;
    const title = el('div', 'results-title' + (won ? ' win' : ''), won ? 'CHAMPION!' : `#${place} PLACE`);
    const champ = st[0]!;
    const sub = el('div', 'results-sub', won ? 'You are the Archwarlock of the Molten Ring.' : `${champ.name} is crowned Archwarlock.`);

    // Podium: 2nd, 1st, 3rd.
    const podium = el('div', 'podium');
    for (const idx of [1, 0, 2]) {
      const c = st[idx];
      if (!c) continue;
      const col = el('div', `podium-col p${idx + 1}` + (c.isHuman ? ' me' : ''));
      const name = el('div', 'podium-name', c.name);
      name.style.color = this.colorOf(c.colorIndex);
      const block = el('div', 'podium-block');
      block.style.setProperty('--c', this.colorOf(c.colorIndex));
      block.append(el('div', 'podium-rank', `${idx + 1}`), el('div', 'podium-pts', `${c.points} pts`));
      col.append(name, block);
      podium.appendChild(col);
    }

    const tiles = el('div', 'tiles');
    const tile = (label: string, value: string | number) => {
      const t = el('div', 'tile');
      t.append(el('div', 'tile-value', String(value)), el('div', 'tile-label', label));
      tiles.appendChild(t);
    };
    tile('Points', me.points);
    tile('Rounds won', me.wins);
    tile('Knockouts', me.kills);
    tile('Ring-outs', me.ringOuts);
    tile('Damage', me.damage);
    tile('Runes', me.runes);
    tile('Gold earned', me.goldEarned);

    let rewards: HTMLElement | null = null;
    if (award && profile) {
      rewards = el('div', 'rewards');
      const tro = el('div', 'reward ' + (award.trophies >= 0 ? 'up' : 'down'), `${award.trophies >= 0 ? '+' : ''}${award.trophies} 🏆`);
      const ess = el('div', 'reward ess', `+${award.essence} ◆`);
      rewards.append(tro, ess, rankBadge(profile.trophies, true));
      if (award.rankUp) rewards.append(el('div', 'reward rankup', `RANK UP: ${award.rankUp.name.toUpperCase()}!`));
      for (const s of award.newSchools) rewards.append(el('div', 'reward unlock', `New school unlocked: ${s.name}`));
    }

    const buttons = el('div', 'results-buttons');
    buttons.append(button('btn btn-primary', 'PLAY AGAIN', () => this.onAgain()), button('btn btn-secondary', 'MAIN MENU', () => this.onMenu()));

    panel.append(title, sub, podium, tiles);
    if (rewards) panel.append(rewards);
    panel.append(buttons);
    this.root.appendChild(panel);
    this.root.classList.remove('hidden');
  }
}
