import { describe, expect, it } from 'vitest';
import { codex } from '../src/codex';
import { cauldronOpen, migrateProfile, NIGHT_SHIFT_DAY, perkTierOpen, reduce, SEASONS, witchOpen, WEEKS, type Profile, type RunState, type Season } from '../src/core';
import { FREE_GOLD, openYear, runLine, unlockAll, unlockSeasons, type Out, type TerminalHost } from '../src/debug/commands';
import { backupSave, restoreSave } from '../src/debug/terminal';

/** The game as the terminal sees it, in memory: the real rules, a profile, a record of what it showed. */
function fakeHost(profile = migrateProfile(null)) {
  let state: RunState | null = null;
  let p: Profile = profile;
  let kept: Profile | null = null;
  const shown: string[] = [];
  const host: TerminalHost = {
    state: () => state,
    dispatch: (a) => {
      const r = reduce(state, a);
      state = r.state;
      return r.events;
    },
    profile: () => p,
    saveProfile: (next) => void (p = next),
    backup: () => (kept ? false : ((kept = p), true)),
    restore: () => (kept ? ((p = kept), (kept = null), true) : false),
    newRun: (season: Season) => {
      state = reduce(null, { type: 'startRun', seed: 'terminal', witch: 'hedge-witch', season }).state;
    },
    goto: (scene) => void shown.push(scene),
    showRun: () => void shown.push('Run'),
  };
  return { host, shown, run: (line: string) => runLine(host, line), get state() { return state!; }, get profile() { return p; } };
}

const text = (out: { text: string }[]) => out.map((o) => o.text).join('\n');
const errors = (out: Out) => out.filter((o) => o.error);

describe('the dev terminal', () => {
  it('lists its commands', () => {
    const t = fakeHost();
    const out = t.run('help');
    expect(text(out)).toContain('market [week]');
    expect(text(out)).toContain('unlock <seasons|all>');
    expect(text(t.run('help finale'))).toContain('Moonless Patron');
  });

  it('starts a run when a skip needs one, in the cottage season, and skips the tutorial', () => {
    const t = fakeHost();
    const out = t.run('night 2');
    expect(errors(out)).toEqual([]);
    expect(text(out)).toContain('started a spring run');
    expect(t.state.week).toBe(2);
    expect(t.state.day).toBe(NIGHT_SHIFT_DAY);
    expect(t.profile.tutorialDone).toBe(true);
    expect(t.shown).toContain('Run');
  });

  it('goes straight to the Night Market of a week with real actions', () => {
    const t = fakeHost();
    expect(errors(t.run('market 3'))).toEqual([]);
    expect(t.state.phase).toBe('night-market');
    expect(t.state.week).toBe(3);
    expect(t.state.offer?.kind).toBe('night-market');
  });

  it('reaches the final Night Shift and its Night Market', () => {
    const t = fakeHost();
    t.run('finale');
    expect([t.state.week, t.state.day]).toEqual([WEEKS, NIGHT_SHIFT_DAY]);
    expect(text(t.run('market'))).toContain('Moonless Patron');
    expect(t.state.phase).toBe('night-market');
  });

  it('jumps to days and closes a day to its dusk', () => {
    const t = fakeHost();
    t.run('day 2 3');
    expect([t.state.week, t.state.day]).toEqual([2, 3]);
    t.run('day night');
    expect([t.state.week, t.state.day]).toEqual([2, NIGHT_SHIFT_DAY]);
    t.run('week 1; dusk');
    expect(['dusk', 'night-market']).toContain(t.state.phase);
  });

  it('starts a run in any season, opening it first', () => {
    const t = fakeHost();
    expect(errors(t.run('season winter'))).toEqual([]);
    expect(t.state.season).toBe('winter');
    expect(t.profile.yearSeasons[0]).toContain('winter');
    expect(t.profile.home).toBe('winter');
  });

  it('chains commands with ;', () => {
    const t = fakeHost();
    t.run('season autumn; market 2');
    expect(t.state.season).toBe('autumn');
    expect(t.state.phase).toBe('night-market');
  });

  it('says what went wrong and stops the line', () => {
    const t = fakeHost();
    expect(errors(t.run('season monsoon'))).toHaveLength(1);
    expect(errors(t.run('day 9'))).toHaveLength(1);
    expect(errors(t.run('fly'))).toHaveLength(1);
    // A rule's refusal comes back as an error too.
    const out = t.run('give no-such-card; week 3');
    expect(errors(out)[0]!.text).toContain('no card');
    expect(t.state.week).toBe(1);
  });

  it('keeps a copy of the save before its first change, and restore puts it back', () => {
    const t = fakeHost();
    const before = t.profile;
    expect(text(t.run('unlock all'))).toContain('kept a copy');
    expect(text(t.run('rep 5'))).not.toContain('kept a copy');
    expect(t.profile).not.toBe(before);
    t.run('restore');
    expect(t.profile).toBe(before);
    expect(text(t.run('restore'))).toContain('nothing to restore');
  });

  it('free mode owns every perk and fills the purse', () => {
    const t = fakeHost();
    t.run('week 1; free');
    expect(t.profile.perks).toHaveLength(codex.perks.size);
    expect(t.state.gold).toBe(FREE_GOLD);
  });

  it('goes to the cottage and the title screen', () => {
    const t = fakeHost();
    t.run('cottage autumn; title');
    expect(t.shown).toEqual(['Cottage', 'Title']);
    expect(t.profile.home).toBe('autumn');
    expect(t.profile.yearSeasons[0]).toContain('autumn');
  });

  it('gives cards, relics, potions and recipes, and sets the weather', () => {
    const t = fakeHost();
    const relic = [...codex.relics.keys()][0]!;
    const recipe = [...codex.recipes.keys()][0]!;
    const out = t.run(`week 1; relic ${relic}; potion ${recipe} fine; learn all; weather snow; gold 50`);
    expect(errors(out)).toEqual([]);
    expect(t.state.relics).toContain(relic);
    expect(t.state.shelf.at(-1)?.recipe).toBe(recipe);
    expect(t.state.knownRecipes.length).toBe(codex.recipes.size);
    expect(text(t.run('list relics'))).toContain(relic);
  });
});

describe('unlocking the profile', () => {
  it('opens every season in every Year', () => {
    const p = unlockSeasons(migrateProfile(null));
    expect(p.yearSeasons).toEqual([[...SEASONS]]);
  });

  it('opens witches, cauldrons, perk tiers and the Codex with unlock all', () => {
    const p = unlockAll(migrateProfile(null));
    expect(p.tutorialDone).toBe(true);
    for (const id of codex.witches.keys()) expect(witchOpen(p, id)).toBe(true);
    for (const id of codex.cauldrons.keys()) expect(cauldronOpen(p, id)).toBe(true);
    for (const tier of [1, 2, 3, 4]) expect(perkTierOpen(p, tier)).toBe(true);
    expect(p.almanac).toHaveLength(codex.almanac.size);
    expect(p.reputation).toBeGreaterThanOrEqual(FREE_GOLD);
  });

  it('opens Years up to the one asked for and plays it', () => {
    const p = openYear(migrateProfile(null), 3);
    expect(p.yearSeasons).toHaveLength(3);
    expect(p.year).toBe(3);
    expect(p.boonOffer).toHaveLength(3);
    expect(migrateProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('the terminal save backup', () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    } as unknown as Storage & { data: Map<string, string> };
  }

  it('keeps the profile and runs once and restores them, clearing slots that were empty', () => {
    const ls = fakeStorage();
    ls.setItem('elmbrook.profile', 'mine');
    expect(backupSave(ls)).toBe(true);
    ls.setItem('elmbrook.profile', 'demo');
    ls.setItem('elmbrook.run', 'demo run');
    expect(backupSave(ls)).toBe(false);
    expect(restoreSave(ls)).toBe(true);
    expect(ls.getItem('elmbrook.profile')).toBe('mine');
    expect(ls.getItem('elmbrook.run')).toBeNull();
    expect(restoreSave(ls)).toBe(false);
  });
});
