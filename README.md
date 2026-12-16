# Molten Magi

Physics-knockback roguelite arena for CrazyGames (desktop, keyboard + mouse). TypeScript + Vite + Three.js; all art and audio is procedural (no asset files).
See [SPEC.md](SPEC.md) for architecture rules, CrazyGames launch requirements and the phase roadmap.

```bash
npm install
npm run dev        # local dev server
npm test           # core simulation tests (headless)
npm run lint       # includes the "src/core must not import three" rule
npm run build      # production bundle in dist/
```

Debug URL flags: `?fakeads=1` (simulate CrazyGames ads locally), `?mod=meteors|ice|gale|frenzy|quake|heavy|runestorm` (force a round modifier in bot/attract worlds), `?bots=1` (spectate an all-bot match), `?seed=123`, `?q=low|medium|high`, `?hud=0`, `?manual=1` (no rAF loop; drive with `window.__wb.advance(seconds)`).

Visual self-check: `npm run build && npx vite preview` then `npm run shots` (writes PNGs to `shots/`).
Package for upload: `npm run package` → `molten-magi.zip`. Store art candidates: `npm run promo` (needs preview server).
Submission checklist: [docs/CRAZYGAMES_SUBMISSION.md](docs/CRAZYGAMES_SUBMISSION.md).
End-to-end match flow (menu → 5 rounds with shop → results → pause): `npm run flow`.

Controls: WASD move, mouse aim, LMB fireball, RMB/F grip hook, Space/Shift blink, Q seeker, E shield rush, R mirror wall.
