import { parseProfile, serializeProfile, type Profile } from '../core/profile';
import { BRAND } from '../brand';
import { platform } from '../platform/crazygames';

const KEY = `${BRAND.key}-profile`;

/** Load the player's profile from CrazyGames cloud data (or localStorage when off-platform). */
export function loadProfile(): Profile {
  return parseProfile(platform.getItem(KEY));
}

export function saveProfile(p: Profile): void {
  platform.setItem(KEY, serializeProfile(p));
}
