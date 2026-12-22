import type Phaser from 'phaser';
import { MAX_YEAR, NIGHT_SHIFT_DAY, rentOf, SEASONS, seasonsOf, skyTime, WEEKS, type RunState } from '../core';
import { PALETTE } from '../art/palette';
import { loadProfile, saveProfile } from '../profile';
import { store } from '../store';

// Dev overlay (backtick): seed, a state inspector, add gold, jump to any day, export the action log,
// and a button for the terminal (terminal.ts).
// Plain DOM on top of the canvas so it never touches game rendering.

const CSS = `
#elmbrook-overlay { position: fixed; top: 8px; right: 8px; width: 300px; max-height: calc(100% - 16px); overflow: auto;
  background: ${PALETTE.k}e8; color: ${PALETTE.a}; border: 1px solid ${PALETTE.h}; border-radius: 4px; padding: 8px 10px;
  font: 11px/1.45 ui-monospace, Menlo, Consolas, monospace; z-index: 10; }
#elmbrook-overlay h2 { margin: 0 0 4px; font-size: 12px; color: ${PALETTE.y}; }
#elmbrook-overlay .row { display: flex; gap: 6px; align-items: center; margin: 6px 0; flex-wrap: wrap; }
#elmbrook-overlay button, #elmbrook-overlay select { font: inherit; background: ${PALETTE.h}; color: ${PALETTE.a};
  border: 1px solid ${PALETTE.a}55; border-radius: 3px; padding: 1px 6px; cursor: pointer; }
#elmbrook-overlay .dim { opacity: 0.65; }
#elmbrook-overlay pre { white-space: pre-wrap; word-break: break-all; font-size: 10px; max-height: 260px; overflow: auto; }
#elmbrook-overlay ul { margin: 2px 0; padding-left: 16px; }
`;

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}

function summary(s: RunState): string {
  const orders = s.orders
    .map((o) => {
      const want = o.request.kind === 'recipe' ? o.request.recipe : `any ${o.request.family}`;
      return `<li class="${o.status === 'open' ? '' : 'dim'}">${esc(o.customer)}: ${esc(want)}, ${o.minTier}+ · ${o.pay}g${o.bonus ? ` · ${o.bonus}` : ''} · ${o.status}</li>`;
    })
    .join('');
  const deck = s.drawPile.length + s.hand.length + s.discardPile.length + s.cauldron.length;
  return `
    <div>seed <b>${esc(s.seed)}</b> · ${s.season} · ${s.witch} · ${s.cauldronKind}</div>
    <div>week ${s.week} · ${s.day === NIGHT_SHIFT_DAY ? 'Night Shift' : `day ${s.day}`} · ${s.phase} · sky ${skyTime(s)}</div>
    <div>gold <b>${s.gold}</b> · rent due ${rentOf(s)}</div>
    <div>brews ${s.brewsLeft} · discards ${s.discardsLeft} · cauldron ${s.cauldron.length}/${s.cauldronSlots} · shelf ${s.shelf.length}/${s.shelfSize}</div>
    <div>deck ${deck} (draw ${s.drawPile.length}, hand ${s.hand.length}, discard ${s.discardPile.length})</div>
    <div>offer ${s.offer?.kind ?? 'none'}</div>
    <div>orders</div><ul>${orders || '<li class="dim">none</li>'}</ul>`;
}

export function installOverlay(game: Phaser.Game, terminal: { toggle(): void }, openAtStart = false): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'elmbrook-overlay';
  root.hidden = !openAtStart;
  document.body.appendChild(root);

  const weeks = Array.from({ length: WEEKS }, (_, i) => `<option>${i + 1}</option>`).join('');
  const days = Array.from({ length: NIGHT_SHIFT_DAY }, (_, i) => `<option value="${i + 1}">${i + 1 === NIGHT_SHIFT_DAY ? 'night' : i + 1}</option>`).join('');
  root.innerHTML = `
    <h2>Elmbrook dev · \` to close</h2>
    <div class="row"><button id="eo-terminal">terminal (~)</button><span class="dim">skip ahead, unlock all, free mode</span></div>
    <div id="eo-summary"></div>
    <div class="row"><button data-gold="10">+10 gold</button><button data-gold="100">+100 gold</button></div>
    <div class="row">jump to week <select id="eo-week">${weeks}</select> day <select id="eo-day">${days}</select><button id="eo-jump">go</button></div>
    <div class="row"><button id="eo-export">export action log</button><span id="eo-note" class="dim"></span></div>
    <div class="row">tutorial <span id="eo-tut"></span><button id="eo-tut-skip">skip</button><button id="eo-tut-reset">reset</button></div>
    <div class="row">seasons <span id="eo-seasons"></span><button id="eo-seasons-all">open all</button><button id="eo-seasons-reset">spring only</button><button id="eo-year-add">+Year</button></div>
    <details><summary>state</summary><pre id="eo-state"></pre></details>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  const render = () => {
    const s = store.getState();
    $('#eo-summary').innerHTML = s ? summary(s) : '<div class="dim">no run in progress</div>';
    $('#eo-state').textContent = s ? JSON.stringify(s, null, 1) : '';
    $('#eo-tut').textContent = loadProfile().tutorialDone ? 'done' : 'not done';
    const p = loadProfile();
    $('#eo-seasons').textContent = `Year ${p.year} of ${p.yearSeasons.length}: ${seasonsOf(p).join(', ')}`;
  };

  // Redraw the run from the new state after a debug change (the sky may have changed too).
  const redraw = () => {
    if (game.scene.isActive('Run')) game.scene.getScene('Run').scene.restart({ resume: true });
  };

  root.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.id === 'eo-terminal') return terminal.toggle();
    if (el.id === 'eo-tut-skip' || el.id === 'eo-tut-reset') {
      saveProfile({ tutorialDone: el.id === 'eo-tut-skip' });
      $('#eo-note').textContent = el.id === 'eo-tut-skip' ? 'tutorial skipped' : 'tutorial starts with your next new run';
      render();
      return redraw();
    }
    if (el.id === 'eo-year-add') {
      const p = loadProfile();
      if (p.yearSeasons.length < MAX_YEAR) saveProfile({ yearSeasons: [...p.yearSeasons, ['spring']], boons: [...p.boons, null] });
      $('#eo-note').textContent = 'a Year opened: choose it at the cottage';
      return render();
    }
    if (el.id === 'eo-seasons-all' || el.id === 'eo-seasons-reset') {
      const p = loadProfile();
      const all = el.id === 'eo-seasons-all';
      saveProfile(all ? { yearSeasons: p.yearSeasons.map((_, i) => (i === p.year - 1 ? [...SEASONS] : p.yearSeasons[i]!)) } : { yearSeasons: [['spring']], year: 1, boons: [null], boonOffer: null });
      $('#eo-note').textContent = 'seasons changed: the title screen shows them';
      return render();
    }
    if (!store.getState()) return;
    if (el.dataset.gold) {
      store.dispatch({ type: 'debug', op: 'addGold', amount: Number(el.dataset.gold) });
      redraw();
    } else if (el.id === 'eo-jump') {
      store.dispatch({ type: 'debug', op: 'jumpToDay', week: Number($<HTMLSelectElement>('#eo-week').value), day: Number($<HTMLSelectElement>('#eo-day').value) });
      redraw();
    } else if (el.id === 'eo-export') {
      const s = store.getState()!;
      const log = JSON.stringify({ seed: s.seed, actions: store.log }, null, 1);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([log], { type: 'application/json' }));
      a.download = `elmbrook-${s.seed}.json`;
      a.click();
      $('#eo-note').textContent = store.log[0]?.type === 'startRun' ? 'saved; replay with pnpm sim --replay' : 'saved (loaded from a fixture, so not replayable)';
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== '`') return;
    root.hidden = !root.hidden;
    render();
  });
  store.subscribe(() => {
    if (!root.hidden) render();
  });
  render();
}
