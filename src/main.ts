import './style.css';
import { audio } from './audio/Audio';
import { Game } from './game/Game';
import type { ModifierId } from './core/modifiers';
import { platform } from './platform/crazygames';
import type { Quality } from './render/Renderer';

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  await platform.init();
  platform.fakeAds = params.get('fakeads') === '1';
  platform.loadingStart();

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLDivElement;
  const q = params.get('q');
  const seed = params.get('seed');
  const game = new Game(canvas, ui, {
    seed: seed ? Number(seed) : undefined,
    botsOnly: params.get('bots') === '1',
    quality: q === 'low' || q === 'medium' || q === 'high' ? (q as Quality) : undefined,
    hud: params.get('hud') !== '0',
    modifier: (params.get('mod') as ModifierId | null) ?? undefined,
  });

  // Debug hooks for automated screenshots / QA, only with debug flags in the URL.
  if (['manual', 'bots', 'debug'].some((k) => params.has(k))) {
    (window as unknown as { __wb: unknown }).__wb = {
      game,
      audio,
      skip: () => game.skipToNextScreen(),
      buy: (item: Parameters<Game['debugBuy']>[0]) => game.debugBuy(item),
      next: () => game.debugNext(),
      advance(seconds: number, fps = 30) {
        const dt = 1 / fps;
        for (let t = 0; t < seconds; t += dt) game.frame(dt, false);
        game.frame(dt, true);
      },
    };
  }

  if (params.get('manual') !== '1') game.start();
  else game.frame(1 / 60, true);

  document.getElementById('loading')?.classList.add('done');
  platform.loadingStop();
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.textContent = 'Failed to start. Please reload.';
});
