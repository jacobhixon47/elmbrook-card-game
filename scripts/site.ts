// `pnpm site`: builds the marketing website into `dist-site/`, ready for GitHub Pages.
//   pnpm site               screenshots, art, the page, and the game itself at play/
//   pnpm site --no-shots    reuse the screenshots already in site/public/shots
//   pnpm site --no-play     leave the playable build out (faster while working on the page)
//   pnpm site:dev           the page with hot reload (run `pnpm site` once first for the images)
//
// No images are committed for the site. Screenshots come from fixtures, the way `pnpm snap` takes
// them, so they follow the game as it changes; portraits are rasterized from the sprite code; the
// hero is the title screen's painted backdrop. All of it lands in site/public/ (gitignored).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { createServer } from 'vite';
import { BACKDROPS } from '../src/art/backdrops';
import { rasterize } from '../src/art/sprite';
import { PORTRAITS } from '../src/art/sprites';
import { launchBrowser } from './browser';

type Rect = { left: number; top: number; width: number; height: number };
type Shot = { file: string; fixture: string; crop?: Rect };

/** The Night Market square without the HUD round it: the eight stalls, the fountain and the gate. */
const SQUARE: Rect = { left: 140, top: 95, width: 1000, height: 540 };

export const SHOTS: Shot[] = [
  // A day at the stall, in order.
  { file: 'day-orders', fixture: 'run-visitor-board' },
  { file: 'day-brew', fixture: 'run-familiars' },
  { file: 'day-twilight', fixture: 'run-forage' },
  { file: 'day-market', fixture: 'run-market-lantern' },
  // Townsfolk.
  { file: 'story', fixture: 'run-story' },
  { file: 'patron', fixture: 'run-patron-arrives' },
  // The Night Market, and the square through the seasons.
  { file: 'market-spring', fixture: 'run-market-spring', crop: SQUARE },
  { file: 'market-summer', fixture: 'run-market-summer', crop: SQUARE },
  { file: 'market-autumn', fixture: 'run-fair-harvest-stalls', crop: SQUARE },
  { file: 'market-winter', fixture: 'run-vigil-square', crop: SQUARE },
  { file: 'stall-fortune', fixture: 'run-market-fortune' },
  { file: 'stall-hearth', fixture: 'run-market-hearth' },
  // Between runs. The cottage loses its top strip, where the walking hint sits.
  { file: 'cottage', fixture: 'cottage-autumn', crop: { left: 0, top: 30, width: 1280, height: 660 } },
  { file: 'cottage-winter', fixture: 'cottage-winter', crop: { left: 0, top: 30, width: 1280, height: 660 } },
];

/** Townsfolk shown on the page, by portrait id. */
const FACES = ['bea-thornwick', 'old-tobin', 'pip-and-quill', 'sister-alder', 'marlowe-vance', 'the-gardener', 'lantern-witch', 'moth-duchess', 'wisp-courier', 'moonless-patron'];

const args = process.argv.slice(2);
const PUBLIC = 'site/public';
const OUT = 'dist-site';

async function shots() {
  const dir = join(PUBLIC, 'shots');
  mkdirSync(dir, { recursive: true });
  const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('vite did not report a URL');
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    for (const shot of SHOTS) {
      await page.goto(`${url}?fixture=${shot.fixture}&noanim=1`);
      await page.waitForFunction(() => window.__elmbrook?.ready, null, { timeout: 15000 });
      let img = sharp(await page.locator('canvas').screenshot());
      if (shot.crop) img = img.extract(shot.crop);
      // Pixel art: lossless keeps every edge, and it is still smaller than a PNG.
      await img.webp({ lossless: true, effort: 4 }).toFile(join(dir, `${shot.file}.webp`));
      console.log(`✓ ${shot.file} ← ${shot.fixture}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

async function art() {
  const dir = join(PUBLIC, 'art');
  mkdirSync(dir, { recursive: true });
  for (const id of FACES) {
    const def = PORTRAITS.find((p) => p.id === `portrait/${id}`);
    if (!def) throw new Error(`no portrait/${id}`);
    const { width, height, data } = rasterize(def);
    await sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).png().toFile(join(dir, `${id}.png`));
  }
  // The hero is the title screen's own painting; the icon is its firefly jar, as for the desktop app.
  copyFileSync(join('public', BACKDROPS.title.file), join(dir, 'title.png'));
  const jar = { left: 71, top: 150, width: 182, height: 182 };
  await sharp(join('public', BACKDROPS.title.file)).extract(jar).resize(64, 64, { kernel: 'nearest' }).png().toFile(join(dir, 'icon.png'));
  await sharp(join('public', BACKDROPS.title.file)).resize(1280, 720, { kernel: 'nearest' }).png().toFile(join(dir, 'share.png'));
  console.log(`✓ ${FACES.length} portraits, the hero and the icon`);
}

if (!args.includes('--no-shots') || !existsSync(join(PUBLIC, 'shots'))) await shots();
await art();

const vite = (...a: string[]) => execFileSync('pnpm', ['exec', 'vite', ...a], { stdio: 'inherit' });
rmSync(OUT, { recursive: true, force: true });
vite('build', 'site', '--base=./', '--outDir', `../${OUT}`, '--emptyOutDir');
if (!args.includes('--no-play')) vite('build', '--base=./', '--outDir', `${OUT}/play`);
console.log(`✓ ${OUT}/ (open ${OUT}/index.html through a server, e.g. pnpm exec vite preview --outDir ${OUT})`);
