# Technical Design

Goal: a codebase Claude Code can build, run, test, see and tune end to end, with no game-editor GUI. Jacob should only ever need a browser.

## Stack

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | One language for game, tools and tests. |
| Engine | Phaser (latest stable at scaffold time) | Mature 2D web engine, huge docs/training data, tweens/particles/sound built in. |
| Build/dev | Vite | Sub-second hot reload. |
| Packages | pnpm | Fast, strict lockfile. |
| Unit tests | Vitest | Fast, Vite-native. |
| E2E + screenshots | Playwright (Chromium) | Claude drives the real game and looks at it. |
| Fonts | Pixelify Sans, Silkscreen, VT323 for digits (OFL, `@fontsource`) | Pixel fonts with no external requests. |
| Data validation | Zod | Content files are checked at build and test time. |
| Dialogue | Ink via inkjs | Plain-text narrative scripts, compiled in the build (inkjs ships a compiler). |
| Desktop (later) | Tauri | Small native wrapper for Steam builds. |
| CI | GitHub Actions | typecheck, test, build, deploy preview. |

## Repo layout

This repo is the card game only. The codex is kept self-contained in `src/codex` so it can be extracted into a shared package when the shop-sim game starts.

```
elmbrook-card-game/
  CLAUDE.md
  docs/                gdd.md, tech.md, art-pipeline.md, milestones.md
  src/
    core/              PURE rules engine. No Phaser, no DOM, no Math.random (lint-enforced).
    codex/             world data: zod schemas + content tables (shared with the sibling game later)
    art/               palette, sprite grids, procedural generators, Pixmap raster
    audio/             sound effects synthesised in code, and the Web Audio player
    view/              Phaser game objects: cards, crisp text, (later) panels and HUD
    scenes/            Boot, Title, Hand (M0 demo), ArtSheet; Run, Calendar, NightMarket later
    debug/             URL params, fixtures loader, window hook
    store.ts           holds RunState, dispatches actions through core
    main.ts            Phaser config, integer zoom
  fixtures/*.json      states/scenes for snaps and tests
  scripts/             snap.ts, art-sheet.ts, art-check.ts, sim.ts (M1)
  tests/               vitest
```

## Core architecture (the most important rule)

The rules engine is a pure, deterministic state machine:

```ts
reduce(state: RunState, action: Action): { state: RunState; events: GameEvent[] }
```

- **State** is plain serialisable data (no class instances, no Phaser objects). Save files and fixtures are just `RunState` JSON.
- **Actions** are player intents: `selectOrder`, `slotCard`, `brew`, `discard`, `deliver`, `decline`, `pickReward`, `chooseErrand`, `buy`, ...
- **Events** describe what happened, in order, for the view to animate: `cardDrawn`, `potencyAdded`, `harmonyMultiplied`, `familiarTriggered`, `potionBrewed`, `orderFulfilled`, `rentPaid`, ...
- **Randomness** comes only from a seeded RNG stored in state (e.g. a small PCG/xorshift; store the seed/state, never call `Math.random`). Same seed + same actions = same run, always.
- **Scoring** is a pipeline of small pure functions in the resolution order defined in GDD §6.3, each emitting events.
- **Content is data.** Card/familiar/patron effects are data-described where possible; when code is needed, effects are registered by ID in an effects table, never special-cased in scenes.

The Phaser layer never mutates game rules. It dispatches actions, receives `{state, events}`, and plays the events as animations, then settles to render `state`.

Why this matters for agentic dev: Claude can test every rule headlessly in milliseconds, run thousands of simulated runs for balance, and reproduce any bug from a seed + action log.

## Debug and verification harness

Built in M0 and kept working forever.

- **URL params** in dev: `?fixture=<name>` loads `fixtures/<name>.json` straight into the right scene; `?seed=<n>` starts a fresh run with that seed; `?speed=10` speeds animations; `?noanim=1` skips them.
- **Window hook** in dev: `window.__elmbrook = { getState, dispatch, events$ }` so Playwright can drive the game deterministically without pixel-clicking.
- **`pnpm snap <fixture...> [--out path]`** opens each fixture in headless Chromium at 1280×720 (2× zoom), waits for the scene to report ready, writes a PNG to `.snaps/`, and fails on any console error. Claude reads the PNG to check its own visual work. Uses `/opt/pw-browsers/chromium` or `CHROMIUM_PATH` when present.
- **`pnpm snap:all`** snaps every fixture; used for visual review and as optional screenshot regression in CI.
- **`pnpm sim --runs 2000 --strategy greedy`** plays full runs headlessly with simple bot strategies and prints: win rate, rent-failure week histogram, average quality per week, most/least picked cards, gold curve, and order variety (a recipe named twice on one board, requests repeating yesterday's, and the recipe asked for most). Balance changes should come with a before/after sim report. `--strategy skilled|casual|novice` plays as people do, slipping at a rate per decision (`PERSONAS` in `src/sim/bot.ts`); `--career n` plays n whole saves from a new profile, buying perks and climbing Years, and reports runs to each milestone and win rates by Year, witch, cauldron, boon and keepsake. `pnpm balance` runs the whole balance check in parallel (see `docs/balance-check.md`). `--strategy random` fuzzes the rules with random (mostly illegal) actions; `--season` picks the season; `--friends n` plays with every regular at Friendship level n. The bots live in `src/sim/` and only read state and return actions, like the UI. A crashed run is written to `.sim/<seed>.json`.
- **Rejected actions:** an action that breaks a rule returns the old state and one `rejected` event with a reason, so the UI can explain it and the sim can count it (the greedy bot should never trigger one).
- **`pnpm test:coverage`** runs the tests with coverage on `src/core`; CI fails under 90% lines.
- **Dev overlay** (backtick key): current seed, state inspector, buttons to add gold, draw specific cards, jump to any day.
- **Dev terminal** (`~`, Shift+backtick, or the overlay's button): typed commands for demos, chained with `;`. Skip to a day, the Night Shift, the finale or straight into the Night Market (with real actions, passing every pick); start a run in any season; `unlock seasons`, `unlock all`, `free` (everything open, every perk owned, 9999g), `year <n>`; give cards, relics, potions. The first command that changes the save keeps a copy and `restore` puts it back. Commands are `src/debug/commands.ts` (pure, tested against a fake host); the DOM is `src/debug/terminal.ts`. It ships in every build, like the overlay.
- **Action log export**: any run can be saved as `{seed, actions[]}` (dev overlay button, or `window.__elmbrook.getLog()`) and replayed with `pnpm sim --replay <file>` or `replay(actions)` in tests. Bug reports = a replay file.

## Rendering

- Base resolution **640×360** in world units. The canvas is 640×360 × the largest whole-number zoom that fits the window, and every scene's camera zooms by that factor (`pixelCamera`). Pixel art stays crisp (`pixelArt`, `roundPixels`) while text renders at screen resolution. A window resize that changes the zoom reloads the page.
- One pixel font with an open licence for UI text, rendered at integer sizes.
- "Juice" comes from code, not art: tweens for card hover/lift/wobble, squash-and-stretch on brew, number pops, particles for bubbles and sparkles, screen shake on big scores. This keeps the art list small and code-authorable (static sprites only for v1; see art-pipeline.md).
- Card faces are baked at boot into one texture per card id at screen resolution: procedural frame + 16×16 icon at 2× + essence pips + sharp text. Only the icon is unique art per card. Cards are 56×76.
- WebGL `maxTextures` is set to 1. Phaser 4.2's multi-texture batching corrupted rotated sprites under software WebGL (SwiftShader, which CI and snaps use). Revisit once textures are packed into an atlas (`?maxtex=-1` to compare).

## Persistence

- Meta-progression (codex, regulars' Friendship, unlocks, settings) in a versioned save object with migrations, stored in `localStorage` on web and a file under Tauri. In the build: `core/meta.ts` holds the `Profile` (`PROFILE_VERSION`) and `migrateProfile`, which walks `PROFILE_MIGRATIONS` one version at a time and repairs bad fields; an unreadable or newer profile starts fresh. `src/profile.ts` is the storage (`elmbrook.profile`). Version 2 added Reputation and perks, version 3 the Almanac entries done, version 4 the Codex entries met (`codex`, from the run's `stats.met`), and version 5 each Year's open seasons (`yearSeasons`, in place of `seasons`), the Year chosen, each Year's boon and any boons on offer, and version 6 the sound settings (`settings`: volume and mute, changed on the title screen or with M anywhere); run version 11 added `stats` (orders filled, potions sold), with its migration from 10, version 12 the stats Almanac goals read (rents paid, best tier brewed, most familiars and relics held, curses taken), version 13 `stats.met`, the Codex ids a run has met, and version 14 `year`. `startRun` takes `year` and `boon` too; `pnpm sim --year n --boon id` sims a later Year. A run gets `unlocks` from the Almanac (`almanacUnlocks`) and `perks` from the profile, except in the tutorial and fixtures. A Title fixture can set `profile` to show any profile.
- Mid-run save = current `RunState` (resume after closing the tab). In the build: `src/save.ts` keeps one run in `localStorage` (`elmbrook.run`) after every change, clears it when the run ends, and loads it through `migrateRun`: when a state change would break old saves, bump `RUN_VERSION` and add the step from the old version to `RUN_MIGRATIONS` in `core/meta.ts`. A version with no step, or from a newer build, isn't offered. The title screen offers Continue or New run. Fixture runs and the tutorial are never saved.

## Preview workflow

1. **Default:** `pnpm dev`, then open the URL in VS Code's Simple Browser (Command Palette → "Simple Browser: Show") next to the Claude Code panel. It hot-reloads on every save.
2. **Claude's eyes:** `pnpm snap` + reading the PNG; Playwright scripts for flows.
3. **Optional terminal pane (M6+):** a Claude Code mod in `tools/preview-mod/` that runs the dev build in headless Chromium, streams frames into a side pane via the mod API's `Image` element and `$.ui.blit`, and forwards keys/clicks. Works in image-capable terminals (Ghostty, kitty, iTerm2, WezTerm), not in the VS Code or desktop surfaces today. Nice-to-have, not on the critical path.

## Shipping

- **Web:** `pnpm build` → static site. Deploy to itch.io (butler) or GitHub Pages from CI.
- **Desktop/Steam:** Tauri 2 wraps the same Vite build (`src-tauri/`, a 1280×720 window that scales down to 640×360). `pnpm desktop` runs it against the dev server and `pnpm desktop:build` makes an installer for this machine. The app is called Elmbrook (window and installer, Jacob, Oct 21). Its icon is the firefly jar cut from the title screen's painted backdrop by `scripts/app-icon.ts`, and `tauri icon` makes every size from it at build time, so no icon PNGs are committed. The game fills the window (`view/zoom.ts`, `view/display.ts`): it draws at the size of the whole screen in device pixels and the canvas is sized to the window, so going fullscreen is already sharp without the reload that would drop fullscreen. The **Desktop** workflow (`.github/workflows/desktop.yml`, run from the Actions tab or by a `v*` tag) builds Windows (NSIS installer), Mac (universal DMG) and Linux (AppImage and deb), each a workflow artifact: the private download for friends. Builds are unsigned for now, so Windows SmartScreen and macOS Gatekeeper warn on first open (on a Mac, right-click and Open). Saves still live in the webview's `localStorage`, which Tauri keeps per app. Steamworks integration (achievements) comes later as a Tauri plugin.

## Conventions

- `pnpm typecheck && pnpm test` must pass before a task is done.
- No `any`. Content is validated by zod at test time; invalid content fails CI.
- Every new screen or major UI state gets a fixture and a snap.
- Every scene calls `markReady(this)` once fully drawn, so snaps never catch half-built frames.
- Every bug fix gets a regression test (core) or a replay/fixture test (view).
- Keep the core free of Phaser imports (enforce with an ESLint `no-restricted-imports` rule).
