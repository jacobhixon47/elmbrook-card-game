import '@fontsource/pixelify-sans/400.css';
import '@fontsource/silkscreen/400.css';
import digitsUrl from '@fontsource/vt323/files/vt323-latin-400-normal.woff2?url';
import Phaser from 'phaser';
import { installHook } from './debug/hook';
import { installOverlay } from './debug/overlay';
import { installTerminal } from './debug/terminal';
import { loadFixture, params } from './debug/params';
import { ArtSheet } from './scenes/ArtSheet';
import { Boot } from './scenes/Boot';
import { Run } from './scenes/Run';
import { Title } from './scenes/Title';
import { Cottage } from './scenes/Cottage';
import { BASE_H, BASE_W, ZOOM } from './view/zoom';
import { installDisplay, isFullscreen, setFullscreen } from './view/display';
import { installDigits } from './view/text';
import { play, setSound, soundSettings, unlockAudio } from './audio/sfx';


async function start() {
  // Text measures wrong if Phaser draws before the web fonts arrive.
  await Promise.all([document.fonts.load('8px "Pixelify Sans"'), document.fonts.load('8px Silkscreen'), installDigits(digitsUrl)]);

  const game = new Phaser.Game({
    type: params.get('renderer') === 'canvas' ? Phaser.CANVAS : Phaser.AUTO,
    parent: 'game',
    width: BASE_W * ZOOM,
    height: BASE_H * ZOOM,
    backgroundColor: '#1a1423',
    pixelArt: true,
    antialias: false,
    // One texture per batch. Multi-texture batching corrupted rotated sprites under
    // software WebGL (SwiftShader) in Phaser 4.2; a card game has draw calls to spare.
    // Try ?maxtex=-1 to compare once textures are packed into atlases.
    render: { maxTextures: params.get('maxtex') ? Number(params.get('maxtex')) : 1 },
    roundPixels: true,
    scale: { mode: Phaser.Scale.NONE },
    scene: [Boot, Title, Cottage, Run, ArtSheet],
  });
  // Textures and text are rendered for one zoom level; a different one needs a fresh boot.
  installDisplay(game.canvas);
  // Browsers hold audio until the first click or key. M mutes and unmutes anywhere.
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', (e) => {
    unlockAudio();
    if ((e.key === 'm' || e.key === 'M') && !e.repeat) {
      setSound({ muted: !soundSettings().muted });
      play('click');
    }
    // Alt+Enter goes fullscreen and back, as in most desktop games.
    if (e.key === 'Enter' && e.altKey && !e.repeat) {
      e.preventDefault();
      void setFullscreen(!isFullscreen());
    }
  });
  installHook(game);
  installOverlay(game, installTerminal(game, loadFixture()?.terminal), loadFixture()?.overlay === true);
}

void start();
