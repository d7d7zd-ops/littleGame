import { parseProfile, serializeProfile, type Profile } from '../core/profile';
import { platform } from '../platform/crazygames';

const KEY = 'warlock-brawl-profile';

/** Load the player's profile from CrazyGames cloud data (or localStorage when off-platform). */
export function loadProfile(): Profile {
  return parseProfile(platform.getItem(KEY));
}

export function saveProfile(p: Profile): void {
  platform.setItem(KEY, serializeProfile(p));
}
