import type Phaser from 'phaser';
import { runStartChoice, type Season } from '../core';
import { PALETTE } from '../art/palette';
import { loadProfile, saveProfile, setOutKit } from '../profile';
import { store } from '../store';
import { resetLog } from '../view/activity';
import { COMMAND_NAMES, runLine, type Out, type TerminalHost } from './commands';

// The dev terminal (Shift+backtick, the ~ key): type commands to skip to a part of a run or open
// everything in the profile, for demos. The commands are in commands.ts; this is the DOM and the
// game it drives. Like the overlay, plain DOM on top of the canvas.

const CSS = `
#elmbrook-terminal { position: fixed; left: 8px; bottom: 8px; width: min(820px, calc(100% - 16px)); height: min(380px, 55%);
  display: flex; flex-direction: column; background: ${PALETTE.k}f0; color: ${PALETTE.a}; border: 1px solid ${PALETTE.h};
  border-radius: 4px; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace; z-index: 11; }
#elmbrook-terminal[hidden] { display: none; }
#elmbrook-terminal .head { padding: 4px 10px; color: ${PALETTE.y}; border-bottom: 1px solid ${PALETTE.h}; }
#elmbrook-terminal pre { flex: 1; margin: 0; padding: 6px 10px; overflow: auto; white-space: pre-wrap; word-break: break-word; font: inherit; }
#elmbrook-terminal pre .cmd { color: ${PALETTE.y}; }
#elmbrook-terminal pre .err { color: ${PALETTE.R}; }
#elmbrook-terminal label { display: flex; gap: 6px; padding: 4px 10px 6px; border-top: 1px solid ${PALETTE.h}; color: ${PALETTE.y}; }
#elmbrook-terminal input { flex: 1; font: inherit; background: transparent; color: ${PALETTE.w}; border: 0; outline: 0; }
`;

const BACKUP = 'elmbrook.terminal-backup';
const HISTORY = 'elmbrook.terminal-history';
/** What the terminal can change: the profile and both run slots (save.ts). */
const SAVE_KEYS = ['elmbrook.profile', 'elmbrook.run', 'elmbrook.endless'];

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** Keep the save as it is, once: the first terminal change keeps a copy, `restore` puts it back. */
export function backupSave(ls = storage()): boolean {
  if (!ls || ls.getItem(BACKUP) !== null) return false;
  ls.setItem(BACKUP, JSON.stringify(Object.fromEntries(SAVE_KEYS.map((k) => [k, ls.getItem(k)]))));
  return true;
}

export function restoreSave(ls = storage()): boolean {
  const raw = ls?.getItem(BACKUP);
  if (!ls || raw == null) return false;
  const kept = JSON.parse(raw) as Record<string, string | null>;
  for (const k of SAVE_KEYS) {
    const v = kept[k];
    if (v == null) ls.removeItem(k);
    else ls.setItem(k, v);
  }
  ls.removeItem(BACKUP);
  return true;
}

/** The game's side of the commands. Showing the run waits until the whole line has run. */
function gameHost(game: Phaser.Game, pending: { show: boolean }): TerminalHost {
  const switchTo = (key: string, data: object) => {
    for (const s of game.scene.getScenes(true)) if (s.scene.key !== key) game.scene.stop(s.scene.key);
    if (game.scene.isActive(key)) game.scene.getScene(key).scene.restart(data);
    else game.scene.start(key, data);
  };
  return {
    state: () => store.getState(),
    dispatch: (a) => store.dispatch(a),
    profile: loadProfile,
    saveProfile: (p) => void saveProfile(p),
    backup: () => backupSave(),
    restore: () => {
      const done = restoreSave();
      if (done) switchTo('Title', {});
      return done;
    },
    newRun: (season: Season) => {
      store.dispatch({ type: 'startRun', seed: `demo-${Math.floor(Math.random() * 1e9)}`, ...runStartChoice(loadProfile()), season, ...setOutKit() });
      resetLog(store.getState()!);
      pending.show = true;
    },
    goto: (scene) => {
      pending.show = false;
      switchTo(scene, {});
    },
    showRun: () => void (pending.show = true),
    flush: () => {
      if (pending.show && store.getState()) switchTo('Run', { resume: true });
      pending.show = false;
    },
  } as TerminalHost & { flush(): void };
}

/** `openWith`: open at start, showing what this line printed (fixtures). */
export function installTerminal(game: Phaser.Game, openWith?: string): { toggle(): void } {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'elmbrook-terminal';
  root.hidden = true;
  root.innerHTML = `<div class="head">Elmbrook terminal · help for commands · ~ or Esc to close</div><pre></pre><label>&gt;<input spellcheck="false" autocomplete="off"></label>`;
  document.body.appendChild(root);
  const log = root.querySelector('pre')!;
  const input = root.querySelector('input')!;

  const pending = { show: false };
  const host = gameHost(game, pending) as TerminalHost & { flush(): void };
  let history: string[] = [];
  try {
    history = JSON.parse(storage()?.getItem(HISTORY) ?? '[]') as string[];
  } catch {
    history = [];
  }
  let at = history.length;

  const print = (out: Out, cmd?: string) => {
    if (cmd !== undefined) {
      const line = document.createElement('div');
      line.className = 'cmd';
      line.textContent = `> ${cmd}`;
      log.appendChild(line);
    }
    for (const o of out) {
      const line = document.createElement('div');
      if (o.error) line.className = 'err';
      line.textContent = o.text;
      log.appendChild(line);
    }
    log.scrollTop = log.scrollHeight;
  };
  print([{ text: 'Try: market · finale · season winter · unlock all · free · restore. Type help for the rest.' }]);

  const toggle = (open = root.hidden) => {
    root.hidden = !open;
    if (open) input.focus();
    else input.blur();
  };

  const submit = () => {
    const line = input.value.trim();
    input.value = '';
    if (!line) return;
    if (history.at(-1) !== line) history = [...history, line].slice(-50);
    at = history.length;
    try {
      storage()?.setItem(HISTORY, JSON.stringify(history));
    } catch {
      // History lasts until the tab closes.
    }
    if (line === 'clear') return void (log.textContent = '');
    print(runLine(host, line), line);
    host.flush();
  };

  // Typing here must not reach the game: Phaser and the global keys listen on window.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) input.addEventListener(type, (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
    else if (e.key === 'Escape' || e.key === '~') {
      e.preventDefault();
      toggle(false);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      at = Math.max(0, Math.min(history.length, at + (e.key === 'ArrowUp' ? -1 : 1)));
      input.value = history[at] ?? '';
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const word = input.value.trimStart();
      const hits = COMMAND_NAMES.filter((n) => n.startsWith(word));
      if (hits.length === 1) input.value = `${hits[0]} `;
      else if (hits.length > 1 && word) print([{ text: hits.join('  ') }]);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== '~' || e.repeat) return;
    e.preventDefault();
    toggle();
  });
  if (openWith !== undefined) {
    print(runLine(host, openWith), openWith);
    toggle(true);
  }
  return { toggle: () => toggle() };
}
