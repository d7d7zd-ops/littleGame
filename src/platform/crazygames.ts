/**
 * CrazyGames SDK v3 wrapper. Every call is safe without the SDK (local dev, tests, other hosts).
 * Docs: https://docs.crazygames.com/sdk/
 */

type AdType = 'midgame' | 'rewarded';
interface AdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (e: unknown) => void;
}
interface CGSdk {
  init(): Promise<void>;
  environment: 'local' | 'crazygames' | 'disabled';
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?(cb: (s: { muteAudio?: boolean }) => void): void;
  };
  ad: { requestAd(type: AdType, cb: AdCallbacks): void };
  data?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
}

declare global {
  interface Window {
    CrazyGames?: { SDK: CGSdk };
  }
}

class CrazyGamesPlatform {
  private sdk: CGSdk | null = null;
  private inGameplay = false;
  private loading = false;
  /** Listeners notified when an ad starts/ends (mute audio + pause sim). */
  onAdStart: () => void = () => {};
  onAdEnd: () => void = () => {};
  /** Platform-level "mute audio" setting changed. */
  onMuteChange: (muted: boolean) => void = () => {};

  /** CrazyGames platform mute setting (false when unavailable). */
  get platformMuted(): boolean {
    return !!this.sdk?.game.settings?.muteAudio;
  }

  /** Dev/QA: simulate ads when the SDK is unavailable (?fakeads=1). */
  fakeAds = false;

  /** Whether ads can be requested at all (real SDK or simulation). */
  get adsAvailable(): boolean {
    return this.available || this.fakeAds;
  }

  get available(): boolean {
    return this.sdk !== null && this.sdk.environment !== 'disabled';
  }

  async init(): Promise<void> {
    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return;
    try {
      await sdk.init();
      this.sdk = sdk;
      try {
        sdk.game.addSettingsChangeListener?.((s) => this.onMuteChange(!!s.muteAudio));
      } catch {
        /* optional API */
      }
    } catch (e) {
      console.warn('[cg] SDK init failed', e);
      this.sdk = null;
    }
  }

  loadingStart(): void {
    if (this.loading) return;
    this.loading = true;
    this.safe(() => this.sdk?.game.loadingStart());
  }

  loadingStop(): void {
    if (!this.loading) return;
    this.loading = false;
    this.safe(() => this.sdk?.game.loadingStop());
  }

  gameplayStart(): void {
    if (this.inGameplay) return;
    this.inGameplay = true;
    this.safe(() => this.sdk?.game.gameplayStart());
  }

  gameplayStop(): void {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    this.safe(() => this.sdk?.game.gameplayStop());
  }

  happytime(): void {
    this.safe(() => this.sdk?.game.happytime());
  }

  /** Resolves true if the ad played to completion (for rewarded), false otherwise. Never rejects. */
  requestAd(type: AdType): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.available) {
        if (this.fakeAds) {
          this.simulateAd(type).then(resolve);
          return;
        }
        resolve(false);
        return;
      }
      let started = false;
      this.safe(() =>
        this.sdk!.ad.requestAd(type, {
          adStarted: () => {
            started = true;
            this.onAdStart();
          },
          adFinished: () => {
            if (started) this.onAdEnd();
            resolve(true);
          },
          adError: () => {
            if (started) this.onAdEnd();
            resolve(false);
          },
        }),
      );
    });
  }

  private simulateAd(type: AdType): Promise<boolean> {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'fake-ad';
      el.textContent = `[simulated ${type} ad]`;
      document.body.appendChild(el);
      this.onAdStart();
      setTimeout(() => {
        el.remove();
        this.onAdEnd();
        resolve(true);
      }, 1200);
    });
  }

  getItem(key: string): string | null {
    try {
      if (this.sdk?.data) return this.sdk.data.getItem(key);
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): void {
    try {
      if (this.sdk?.data) this.sdk.data.setItem(key, value);
      else window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      console.warn('[cg]', e);
    }
  }
}

export const platform = new CrazyGamesPlatform();
