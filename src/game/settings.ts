import { BRAND } from '../brand';
import { platform } from '../platform/crazygames';
import type { Quality } from '../render/Renderer';

export interface Settings {
  music: number;
  sfx: number;
  quality: Quality | 'auto';
}

const KEY = `${BRAND.key}-settings`;
const QUALITIES = ['auto', 'high', 'medium', 'low'];

export const defaultSettings = (): Settings => ({ music: 0.6, sfx: 0.8, quality: 'auto' });

const vol = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const o = JSON.parse(platform.getItem(KEY) ?? 'null') as Partial<Settings> | null;
    if (!o) return d;
    return {
      music: vol(o.music, d.music),
      sfx: vol(o.sfx, d.sfx),
      quality: QUALITIES.includes(o.quality as string) ? (o.quality as Settings['quality']) : d.quality,
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  platform.setItem(KEY, JSON.stringify(s));
}
