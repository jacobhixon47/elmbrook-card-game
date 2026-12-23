# Elmbrook: Night Market

A cozy roguelike deckbuilder: run a potion stall in Elmbrook for one lunar month. Brew ingredients into potions for townsfolk, pay rent every week, and survive the Night Market on moon nights.

## Run it

```sh
pnpm install
pnpm dev
```

Open the printed URL. In VS Code: Command Palette → **Simple Browser: Show** → paste the URL, and the game sits in a panel next to Claude Code, reloading on every save.

Jump straight to a screen: `?fixture=hand`, `?fixture=art`, or start a seeded run with `?fixture=hand&seed=my-seed`.

## The website

`site/` is the game's marketing page. `pnpm site` builds it into `dist-site/`: it screenshots fixtures for its pictures, rasterizes the townsfolk portraits from the sprite code, and puts the playable game at `play/`. `pnpm site:dev` serves the page with hot reload once `pnpm site` has made the images. The **Site** workflow (Actions tab) publishes it to GitHub Pages.

## Docs

- [Game design](docs/gdd.md)
- [Technical design](docs/tech.md)
- [Art pipeline (art as code)](docs/art-pipeline.md)
- [Milestones](docs/milestones.md)
