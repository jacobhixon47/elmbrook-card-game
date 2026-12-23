# Elmbrook: Night Market

A roguelike potion-brewing deckbuilder set in the town of Elmbrook. A sibling Stardew-style shop sim will share its world data (`src/codex`) later.

Read before working: `docs/gdd.md` (what to build), `docs/tech.md` (how), `docs/milestones.md` (in what order), `docs/art-pipeline.md` (art as code).

## Commands

- `pnpm dev`: run with hot reload (open in a browser or VS Code's Simple Browser)
- `pnpm market [season] [--snowed]` / `pnpm cottage [season]`: the dev server opened straight on the Night Market or the cottage, in spring, summer, autumn or winter
- `pnpm test` / `pnpm typecheck` / `pnpm lint` / `pnpm build`; `pnpm test:coverage` checks ≥90% on `src/core`
- `pnpm snap <fixture...>`: screenshot fixtures to `.snaps/<fixture>.png`; `pnpm snap:all` for every fixture. Fixtures reach a state with `steps` (see `src/debug/fixture-steps.ts`), `ui` (an open dialogue, picked cards) and `today` (the weather the rules use; `weather` only changes the window)
- `pnpm e2e`: plays week 1 through the real UI in headless Chromium, with animations on
- `pnpm art:check`: validate sprite grids, list cards still on placeholders
- `pnpm art:sheet`: render all art to `.snaps/art-sheet.png` without a browser
- `pnpm art:import <image> <name> [--grid 2 --panel 0]`: pixelize a painted image into `public/backdrops/<name>.png`
- `pnpm art:window`: render the shop window in every season, time of day and weather to `.snaps/window-grades.png` and `.snaps/window-weather.png`
- `pnpm sim --runs <n> [--strategy greedy|skilled|casual|novice|random] [--season s] [--friends n]`: headless balance report; `pnpm sim --career <n> --strategy s` plays whole saves from a new profile; `pnpm sim --endless` plays Endless runs and reports the weeks lasted; `pnpm sim --replay <file>` replays an action log
- `pnpm desktop` / `pnpm desktop:build`: the Tauri desktop app against the dev server, or an installer for this machine (CI's Desktop workflow builds all three platforms)
- `pnpm build:single`: the whole game in one file, `dist-single/elmbrook.html`, that plays when opened from disk in a browser (no installer, so no unsigned-app warning); the Desktop workflow uploads it as `elmbrook-browser`
- `pnpm site [--no-shots] [--no-play]`: the marketing website into `dist-site/` (screenshots from fixtures, portraits from the sprite code, the game at `play/`); `pnpm site:dev` serves `site/` with hot reload. The Site workflow publishes it to GitHub Pages
- `pnpm balance [--quick] [--systems]`: the balance check (`docs/balance-check.md`): every player type in Year 1 and over whole saves, compared with the targets
- Dev overlay: press backtick in the game for seed, state, +gold, jump to day, action-log export, and skipping or resetting the tutorial
- Dev terminal: press `~` (Shift+backtick) for demo commands: `market`, `finale`, `season winter`, `unlock all`, `free`, `restore` (puts the save back); `help` lists the rest

Dev URL params: `?fixture=<name>`, `?seed=<s>`, `?noanim=1`, `?renderer=canvas`, `?backdrops=code` (code-drawn backdrops instead of painted ones), `?season=winter`, `?time=night` and `?weather=snow` (preview the shop window). A first run plays the tutorial; `?tutorial=0` skips it, `?tutorial=1` forces it, and any `?seed=` or fixture skips it unless the fixture sets `ui.tutorial` to a tip id.

## Rules

- `src/core` is pure TypeScript: no Phaser, no DOM, no `Math.random`, no `Date.now` (lint-enforced). Randomness goes through the seeded RNG stored in state.
- Game logic lives in `reduce(state, action) → { state, events }`. Scenes dispatch through `store` and animate events; they never decide rules.
- Content is data in `src/codex`, validated by zod. Effects that need code are registered by id, never special-cased in scenes.
- Art is code (see `docs/art-pipeline.md`): palette keys only, 16×16 sprite grids, procedural generators, baked card faces. The one exception is large painted backdrops: PNGs in `public/backdrops/` made only by `pnpm art:import` and listed in `src/art/backdrops.ts` with their source. No other binary image assets.
- Every scene calls `markReady(this)` when fully drawn. Every new screen or UI state gets a fixture.
- After any visual change: run `pnpm snap` for the affected fixtures and look at the PNGs before calling it done.
- After any balance change (M1+): run `pnpm sim` before and after and include both summaries in the PR. At crucial points (the end of a milestone, a new system or batch of content, a balance pass), run `pnpm balance`, compare with the targets in `docs/balance-check.md`, and add a row to its results.
- Every bug fix gets a regression test or a replay fixture.
- Done = typecheck, lint, tests and `art:check` green, plus snaps reviewed for UI work.
- The repo is public: commit messages, PR descriptions and comments carry no Claude session or project links (no `Claude-Session:` trailer, no claude.ai/code session URLs).
- The GDD is the source of truth for design. If an implementation choice changes design, update the GDD in the same change and say so.
