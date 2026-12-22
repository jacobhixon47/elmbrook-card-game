import { codex } from '../codex';
import {
  CODEX_TABLES, MAX_YEAR, migrateProfile, NIGHT_SHIFT_DAY, rentOf, SEASONS, seasonsOf, TIERS, WEATHERS, WEEKS, chooseYear,
  type Action, type GameEvent, type Profile, type RunState, type Season, type Tier, type Weather,
} from '../core';

// The dev terminal's commands (Shift+backtick in the game): skip to a part of a run, open seasons and
// everything else in the profile, for demos. Plain functions over a host, so they run without Phaser
// or a browser; `terminal.ts` is the DOM side.

/** What the commands can reach. The game's is in `terminal.ts`; tests pass a fake. */
export type TerminalHost = {
  state(): RunState | null;
  dispatch(action: Action): GameEvent[];
  profile(): Profile;
  saveProfile(p: Profile): void;
  /** Keep the profile and saved runs as they are now, unless a copy is already kept. True when this call kept one. */
  backup(): boolean;
  /** Put back the kept copy, if there is one, and forget it. */
  restore(): boolean;
  /** Start a new run in this season, with what the profile brings (perks, Year, boon). */
  newRun(season: Season): void;
  /** Show another scene: the title screen, or the cottage. */
  goto(scene: 'Title' | 'Cottage'): void;
  /** Show the run from its new state (starting the Run scene if another is showing). */
  showRun(): void;
};

/** What a command printed. `error` lines show in red. */
export type Out = { text: string; error?: boolean }[];

/** Gold and Reputation that `free` tops up to: plenty for a demo, and still fits the HUD. */
export const FREE_GOLD = 9999;
export const FREE_REPUTATION = 9999;

class CommandError extends Error {}
const fail = (text: string): never => {
  throw new CommandError(text);
};

const isSeason = (s: string | undefined): s is Season => (SEASONS as readonly string[]).includes(s ?? '');

function seasonArg(s: string | undefined): Season {
  if (!isSeason(s)) fail(`which season? ${SEASONS.join(', ')}`);
  return s as Season;
}

function intArg(s: string | undefined, what: string, lo: number, hi: number): number {
  const n = Number(s);
  if (!s || !Number.isInteger(n) || n < lo || n > hi) fail(`${what} must be ${lo} to ${hi}`);
  return n;
}

/** A day of the week: 1 to 4, or `night` (or 5) for the Night Shift. */
function dayArg(s: string | undefined): number {
  if (s === 'night' || s === 'n') return NIGHT_SHIFT_DAY;
  return intArg(s, 'day', 1, NIGHT_SHIFT_DAY);
}

// ---------------------------------------------------------------- the profile

/** Every Year reached gets all four seasons. */
export function unlockSeasons(p: Profile): Profile {
  return migrateProfile({ ...p, yearSeasons: p.yearSeasons.map(() => [...SEASONS]) });
}

/** Years reached up to `year`, each with every season open, and that Year chosen (with its boons on offer). */
export function openYear(p: Profile, year: number): Profile {
  const n = Math.max(p.yearSeasons.length, year);
  const pad = <T>(list: T[], fill: T): T[] => Array.from({ length: n }, (_, i) => list[i] ?? fill);
  const opened = migrateProfile({
    ...p,
    yearSeasons: pad<Season[]>(p.yearSeasons, []).map(() => [...SEASONS]),
    boons: pad(p.boons, null),
    mutations: pad(p.mutations, []),
    mutationLocked: pad(p.mutationLocked, false),
    years: Math.max(p.years, year - 1),
  });
  return chooseYear(opened, year);
}

/**
 * Everything a save can open: every season in every Year reached, every witch and cauldron, the whole
 * Almanac (so every perk tier, Endless and looping) and Codex, the tutorial done, and Reputation to
 * spend on perks.
 */
export function unlockAll(p: Profile): Profile {
  const almanac = [...p.almanac, ...[...codex.almanac.keys()].filter((id) => !p.almanac.includes(id))];
  const met = Object.values(CODEX_TABLES).flatMap((t) => [...t.keys()]);
  return migrateProfile({
    ...unlockSeasons(p),
    tutorialDone: true,
    wins: Object.fromEntries(SEASONS.map((s) => [s, Math.max(1, p.wins[s])])),
    years: Math.max(1, p.years),
    almanac,
    codex: [...p.codex, ...met.filter((id) => !p.codex.includes(id))],
    witchWins: [...codex.witches.keys()],
    cauldronWins: [...codex.cauldrons.keys()],
    reputation: Math.max(p.reputation, FREE_REPUTATION),
    reputationEarned: Math.max(p.reputationEarned, FREE_REPUTATION),
  });
}

/** The cottage dressed for a season and runs setting out in it: opened in the chosen Year if it was locked, tutorial done. */
export function homeIn(p: Profile, season: Season): Profile {
  const yearSeasons = p.yearSeasons.map((list, i) => (i === p.year - 1 ? SEASONS.filter((x) => list.includes(x) || x === season) : list));
  return migrateProfile({ ...p, yearSeasons, home: season, tutorialDone: true });
}

/** Every cottage perk, owned. */
export const allPerks = (p: Profile): Profile => ({ ...p, perks: [...codex.perks.keys()] });

// ---------------------------------------------------------------- the run

/**
 * Play on through today's end with real actions, passing every pick, until `done` says stop: how the
 * terminal reaches the Night Market or dusk without opening rules of its own.
 */
function playThrough(host: TerminalHost, done: (s: RunState) => boolean): void {
  for (let i = 0; i < 16; i++) {
    const s = host.state()!;
    if (done(s)) return;
    if (s.phase === 'game-over' || s.phase === 'victory') fail('the run ended on the way');
    const step: Action =
      s.phase === 'morning' ? { type: 'openShop' }
      : s.phase === 'brewing' ? { type: 'endDay' }
      : s.offer?.kind === 'reward' ? { type: 'skipReward' }
      : { type: 'passGift' };
    act(host, step);
  }
  fail('could not get there from here');
}

/** Dispatch, failing the command when a rule refuses (the reducer reports refusals as events). */
function act(host: TerminalHost, action: Action): void {
  const refused = host.dispatch(action).find((e) => e.type === 'rejected');
  if (refused?.type === 'rejected') fail(refused.reason);
}

const dayName = (day: number) => (day === NIGHT_SHIFT_DAY ? 'the Night Shift' : `day ${day}`);

// ---------------------------------------------------------------- commands

type Command = {
  usage: string;
  help: string;
  /** Needs a run in progress (starting one in the cottage's season if there is none). */
  run?: boolean;
  /** Changes the profile, so a copy is kept first for `restore` (as run commands do: they change the saved run). */
  profile?: boolean;
  go: (host: TerminalHost, args: string[]) => string;
};

/** A run to work on: the one in progress, or a new one in the cottage's season. */
function ensureRun(host: TerminalHost): string | null {
  if (host.state() && host.state()!.phase !== 'game-over' && host.state()!.phase !== 'victory') return null;
  const season = host.profile().home;
  host.saveProfile({ ...host.profile(), tutorialDone: true });
  host.newRun(season);
  return `started a ${season} run`;
}

function jump(host: TerminalHost, week: number, day: number): void {
  act(host, { type: 'debug', op: 'jumpToDay', week, day });
}

const COMMANDS: Record<string, Command> = {
  help: { usage: 'help [command]', help: 'list the commands, or explain one', go: () => '' },
  status: {
    usage: 'status',
    help: 'where the run is, and what the save has open',
    go: (host) => {
      const p = host.profile();
      const s = host.state();
      const run = s ? `${s.season} run, week ${s.week}, ${dayName(s.day)}, ${s.phase}, ${s.gold}g (rent ${rentOf(s)}g)` : 'no run in progress';
      return `${run}\nYear ${p.year} of ${p.yearSeasons.length}: ${seasonsOf(p).join(', ')} · ${p.reputation} Reputation · ${p.perks.length}/${codex.perks.size} perks · ${p.almanac.length}/${codex.almanac.size} Almanac`;
    },
  },
  day: {
    usage: 'day <day> | day <week> <day>',
    help: 'jump to a day: 1-4, or night for the Night Shift',
    run: true,
    go: (host, [a, b]) => {
      const week = b === undefined ? host.state()!.week : intArg(a, 'week', 1, WEEKS);
      const day = dayArg(b ?? a);
      jump(host, week, day);
      return `week ${week}, ${dayName(day)}`;
    },
  },
  week: {
    usage: 'week <n>',
    help: 'jump to the first day of a week (1-4)',
    run: true,
    go: (host, [a]) => {
      const week = intArg(a, 'week', 1, WEEKS);
      jump(host, week, 1);
      return `week ${week}, day 1`;
    },
  },
  night: {
    usage: 'night [week]',
    help: "jump to the week's Night Shift, with its patron",
    run: true,
    go: (host, [a]) => {
      const week = a === undefined ? host.state()!.week : intArg(a, 'week', 1, WEEKS);
      jump(host, week, NIGHT_SHIFT_DAY);
      return `week ${week}, the Night Shift`;
    },
  },
  finale: {
    usage: 'finale',
    help: "jump to the month's last Night Shift, for the Moonless Patron",
    run: true,
    go: (host) => {
      jump(host, WEEKS, NIGHT_SHIFT_DAY);
      return `week ${WEEKS}, the last Night Shift`;
    },
  },
  market: {
    usage: 'market [week]',
    help: 'go straight to the Night Market',
    run: true,
    go: (host, [a]) => {
      const week = a === undefined ? host.state()!.week : intArg(a, 'week', 1, WEEKS);
      jump(host, week, NIGHT_SHIFT_DAY);
      playThrough(host, (s) => s.phase === 'night-market');
      return `the Night Market, week ${week}${week === WEEKS ? ' (leaving it ends the run: the Moonless Patron was not served)' : ''}`;
    },
  },
  dusk: {
    usage: 'dusk',
    help: 'close today: errands, a fair, the vigil or the Night Market',
    run: true,
    go: (host) => {
      const { week, day } = host.state()!;
      playThrough(host, (s) => s.phase === 'dusk' || s.phase === 'night-market');
      return `dusk, week ${week}, ${dayName(day)}`;
    },
  },
  season: {
    usage: 'season <name>',
    help: 'a new run in a season (opening it if locked)',
    profile: true,
    go: (host, [a]) => {
      const season = seasonArg(a);
      host.saveProfile(homeIn(host.profile(), season));
      host.newRun(season);
      return `a new ${season} run`;
    },
  },
  unlock: {
    usage: 'unlock <seasons|all>',
    help: 'every season, or everything: witches, cauldrons, Almanac, Codex, perk tiers, Reputation',
    profile: true,
    go: (host, [what]) => {
      if (what === 'seasons') {
        host.saveProfile(unlockSeasons(host.profile()));
        return 'every season is open: pick one at the cottage, or type season <name>';
      }
      if (what === 'all') {
        host.saveProfile(unlockAll(host.profile()));
        return 'everything is open: witches, cauldrons and perks are at the cottage';
      }
      return fail('unlock seasons, or unlock all');
    },
  },
  free: {
    usage: 'free',
    help: `unlock all, own every perk, ${FREE_GOLD}g in the run`,
    profile: true,
    go: (host) => {
      host.saveProfile(allPerks(unlockAll(host.profile())));
      const s = host.state();
      if (s && s.gold < FREE_GOLD) act(host, { type: 'debug', op: 'addGold', amount: FREE_GOLD - s.gold });
      return `free mode: everything open, every perk owned${s ? `, ${FREE_GOLD}g` : ''}. Perks apply from the next run`;
    },
  },
  perks: {
    usage: 'perks <all|none>',
    help: 'own every cottage perk, or none (from the next run)',
    profile: true,
    go: (host, [what]) => {
      if (what === 'all') host.saveProfile(allPerks(host.profile()));
      else if (what === 'none') host.saveProfile({ ...host.profile(), perks: [] });
      else fail('perks all, or perks none');
      return what === 'all' ? 'every perk is yours from the next run' : 'no perks';
    },
  },
  year: {
    usage: 'year <n>',
    help: `open Years up to n (1-${MAX_YEAR}) and play Year n`,
    profile: true,
    go: (host, [a]) => {
      const year = intArg(a, 'Year', 1, MAX_YEAR);
      host.saveProfile(openYear(host.profile(), year));
      return `Year ${year}: its rules apply from the next run`;
    },
  },
  gold: {
    usage: 'gold <n>',
    help: 'add gold to the run (negative takes it away)',
    run: true,
    go: (host, [a]) => {
      const n = intArg(a, 'gold', -FREE_GOLD, FREE_GOLD);
      act(host, { type: 'debug', op: 'addGold', amount: n });
      return `${host.state()!.gold}g`;
    },
  },
  rep: {
    usage: 'rep <n>',
    help: 'add Reputation to spend at the cottage',
    profile: true,
    go: (host, [a]) => {
      const n = intArg(a, 'Reputation', -FREE_REPUTATION, FREE_REPUTATION);
      const p = host.profile();
      host.saveProfile({ ...p, reputation: Math.max(0, p.reputation + n), reputationEarned: p.reputationEarned + Math.max(0, n) });
      return `${host.profile().reputation} Reputation`;
    },
  },
  weather: {
    usage: 'weather <kind>',
    help: "set today's weather",
    run: true,
    go: (host, [a]) => {
      if (!(WEATHERS as readonly string[]).includes(a ?? '')) fail(`which weather? ${WEATHERS.join(', ')}`);
      act(host, { type: 'debug', op: 'setWeather', weather: a as Weather });
      return `today is ${a}`;
    },
  },
  give: {
    usage: 'give <card>',
    help: 'put a card in your hand (list cards for the ids)',
    run: true,
    go: (host, [a]) => {
      act(host, { type: 'debug', op: 'giveCard', card: a ?? '' });
      return `${a} is in your hand`;
    },
  },
  relic: {
    usage: 'relic <id>',
    help: 'take a relic (list relics)',
    run: true,
    go: (host, [a]) => {
      act(host, { type: 'debug', op: 'giveRelic', relic: a ?? '' });
      return `${a} is yours`;
    },
  },
  familiar: {
    usage: 'familiar <id>',
    help: 'take a familiar into a free slot (list familiars)',
    run: true,
    go: (host, [a]) => {
      act(host, { type: 'debug', op: 'giveFamiliar', familiar: a ?? '' });
      return `${a} joins you`;
    },
  },
  potion: {
    usage: 'potion <recipe> [tier]',
    help: 'put a potion on the Shelf (list recipes)',
    run: true,
    go: (host, [a, b]) => {
      const tier = (b ?? TIERS.at(-1)) as Tier;
      if (!TIERS.includes(tier)) fail(`which tier? ${TIERS.join(', ')}`);
      act(host, { type: 'debug', op: 'givePotion', recipe: a ?? '', tier });
      return `a ${tier} ${a} is on the Shelf`;
    },
  },
  learn: {
    usage: 'learn <all|recipe>',
    help: 'learn every recipe, or one',
    run: true,
    go: (host, [a]) => {
      const recipes = a === 'all' ? [...codex.recipes.keys()] : [a ?? ''];
      act(host, { type: 'debug', op: 'learnRecipes', recipes });
      return a === 'all' ? `${recipes.length} recipes known` : `${a} learned`;
    },
  },
  list: {
    usage: 'list <kind>',
    help: 'ids: cards, relics, familiars, recipes, perks',
    go: (_host, [a]) => {
      const tables: Record<string, string[]> = {
        cards: [...codex.ingredients.keys(), ...codex.tinctures.keys()],
        relics: [...codex.relics.keys()],
        familiars: [...codex.familiars.keys()],
        recipes: [...codex.recipes.keys()],
        perks: [...codex.perks.keys()],
      };
      return tables[a ?? ''] ? tables[a!]!.join(' ') : fail(`list ${Object.keys(tables).join(', ')}`);
    },
  },
  tutorial: {
    usage: 'tutorial <skip|reset>',
    help: 'mark the tutorial done, or play it on the next new run',
    profile: true,
    go: (host, [a]) => {
      if (a !== 'skip' && a !== 'reset') fail('tutorial skip, or tutorial reset');
      host.saveProfile({ ...host.profile(), tutorialDone: a === 'skip' });
      return a === 'skip' ? 'tutorial skipped' : 'the tutorial plays on your next new run';
    },
  },
  cottage: {
    usage: 'cottage [season]',
    help: 'go home to the cottage, dressed for a season (opening it if locked)',
    profile: true,
    go: (host, [a]) => {
      const season = a === undefined ? host.profile().home : seasonArg(a);
      host.saveProfile(homeIn(host.profile(), season));
      host.goto('Cottage');
      return `the cottage in ${season}`;
    },
  },
  title: { usage: 'title', help: 'the title screen', go: (host) => (host.goto('Title'), 'the title screen') },
  restore: {
    usage: 'restore',
    help: 'put your save back as it was before the terminal',
    go: (host) => (host.restore() ? 'your save is back as it was' : 'nothing to restore: the terminal has not changed your save'),
  },
};

/** Short names people reach for. */
const ALIASES: Record<string, string> = { seasons: 'unlock seasons', nm: 'market', '?': 'help', go: 'day', jump: 'day' };

function helpText(name?: string): string {
  if (name) {
    const c = COMMANDS[name] ?? fail(`no command ${name}`);
    return `${c.usage}\n  ${c.help}`;
  }
  const rows = Object.values(COMMANDS).map((c) => `${c.usage.padEnd(24)} ${c.help}`);
  return ['Commands (chain them with ;  e.g. season winter; finale):', ...rows, 'Up and down recall earlier commands. clear empties this.'].join('\n');
}

/** Run one line: commands separated by `;`. Returns what to print. */
export function runLine(host: TerminalHost, line: string): Out {
  const out: Out = [];
  for (const part of line.split(';')) {
    let words = part.trim().split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
    if (!words.length) continue;
    const alias = ALIASES[words[0]!];
    if (alias) words = [...alias.split(' '), ...words.slice(1)];
    const [name, ...args] = words as [string, ...string[]];
    const cmd = COMMANDS[name];
    if (!cmd) {
      out.push({ text: `no command ${name}: type help`, error: true });
      break;
    }
    try {
      if (name === 'help') {
        out.push({ text: helpText(args[0]) });
        continue;
      }
      if ((cmd.profile || cmd.run) && host.backup()) out.push({ text: 'kept a copy of your save first: restore puts it back' });
      let started: string | null = null;
      if (cmd.run) started = ensureRun(host);
      if (started) out.push({ text: started });
      const said = cmd.go(host, args);
      if (cmd.run) host.showRun();
      out.push({ text: said });
    } catch (e) {
      out.push({ text: e instanceof Error ? e.message : String(e), error: true });
      // A rule refused part way: show what did happen.
      if (cmd.run && host.state()) host.showRun();
      break;
    }
  }
  return out;
}

/** Command names, for Tab completion. */
export const COMMAND_NAMES = [...Object.keys(COMMANDS), ...Object.keys(ALIASES)].sort();
