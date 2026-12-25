import { describe, expect, it } from 'vitest';
import type { GameView } from '../types.ts';
import {
  DENSITIES,
  EMPTY_TEXT,
  SORTS,
  compactLine,
  countLine,
  isDensity,
  kindLine,
  listGames,
  readListState,
  sessionWord,
  shortYear,
  showsYearLabel,
  startDensity,
  tileLine,
  whenLines,
  writeListState,
  yearCounts,
  yearLabelStep,
  yearTip,
} from './listing.ts';
import type { ListState } from './listing.ts';

// Every name, style and date below is made up.

/** A game with the slug of its name. */
function game(name: string, extra: Partial<GameView> = {}): GameView {
  const slug = name.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';
  return { name, plays: 1, dates: ['2024-01-06'], daysSince: 10, longestRun: 1, style: 'Shooter', tags: [], slug, rank: 1, ...extra };
}

const TODAY = '2026-12-19';

function state(extra: Partial<ListState> = {}): ListState {
  return { q: '', sort: 'plays', style: '', ...extra };
}

const STYLES = ['Shooter', 'Co-op puzzle', 'Cards & dice'];

/** Six games in the record's order: most played first. Two share their last session, two their first. */
const TANKS = game('Tiny Tanks', {
  rank: 1,
  plays: 15,
  dates: ['2021-03-06', '2025-07-19'],
  daysSince: 520,
  mode: 'Competitive',
  where: 'Steam',
  tags: ['Tanks', 'Arcade'],
  developer: 'Lantern Works',
});
const MOLES = game('Mole Patrol', {
  rank: 2,
  plays: 9,
  dates: ['2022-05-07', '2026-11-14'],
  daysSince: 35,
  style: 'Co-op puzzle',
  mode: 'Co-op',
  tags: ['Puzzle', 'Digging'],
});
const KITES = game('Paper Kites', {
  rank: 3,
  plays: 4,
  dates: ['2023-03-04', '2026-11-14'],
  daysSince: 35,
  style: 'Cards & dice',
  mode: 'Party',
  where: 'Browser',
  tags: ['Card game'],
});
const BRIDGE = game('Rope Bridge', { rank: 4, plays: 2, dates: ['2023-03-04', '2024-08-10'], daysSince: 863, mode: 'Co-op', tags: ['Physics', 'Arcade'] });
const DAYBREAK = game('404: Daybreak', { rank: 5, dates: ['2020-09-12'], daysSince: 2291, style: 'Cards & dice' });
const OWLS = game('Owl Post', { rank: 6, dates: ['2026-12-05'], daysSince: 14, mode: 'Competitive', developer: 'Quiet Pine' });
const GAMES: readonly GameView[] = [TANKS, MOLES, KITES, BRIDGE, DAYBREAK, OWLS];

const names = (games: readonly GameView[]): string[] => games.map((entry) => entry.name);

describe('the sort and density buttons', () => {
  it('lists the four orders, the default first', () => {
    expect(SORTS).toEqual([
      { key: 'plays', label: 'Most played' },
      { key: 'recent', label: 'Recently played' },
      { key: 'newest', label: 'Newest to the group' },
      { key: 'name', label: 'A–Z' },
    ]);
  });

  it('lists the three densities with their icons', () => {
    expect(DENSITIES).toEqual([
      { key: 'cards', label: 'Cards', icon: 'cards' },
      { key: 'tiles', label: 'Tiles', icon: 'tiles' },
      { key: 'compact', label: 'Compact', icon: 'rows' },
    ]);
  });
});

describe('readListState', () => {
  it('starts with no search, the most played first and every style', () => {
    expect(readListState('', STYLES)).toEqual({ q: '', sort: 'plays', style: '' });
    expect(readListState('?theme=dark&density=tiles', STYLES)).toEqual({ q: '', sort: 'plays', style: '' });
  });

  it('reads the search, the order and the style', () => {
    expect(readListState('?q=kites&sort=name&style=Shooter', STYLES)).toEqual({ q: 'kites', sort: 'name', style: 'Shooter' });
    expect(readListState('?sort=recent', STYLES).sort).toBe('recent');
    expect(readListState('?sort=newest', STYLES).sort).toBe('newest');
    expect(readListState('?sort=plays', STYLES).sort).toBe('plays');
  });

  it('reads a style with a space and an "&"', () => {
    expect(readListState('?style=Cards+%26+dice', STYLES).style).toBe('Cards & dice');
    expect(readListState('?style=Cards%20%26%20dice', STYLES).style).toBe('Cards & dice');
  });

  it('keeps the search as it was typed', () => {
    expect(readListState('?q=+two++words+', STYLES).q).toBe(' two  words ');
    expect(readListState('?q=Caf%C3%A9+%26+more', STYLES).q).toBe('Café & more');
  });

  it('reads a line break in the search as a space, since the search box cannot hold one', () => {
    expect(readListState('?q=paper%0Akites', STYLES).q).toBe('paper kites');
    expect(readListState('?q=paper%0D%0Akites%0D', STYLES).q).toBe('paper kites ');
  });

  it.each(['?sort=cost', '?sort=NAME', '?sort=', '?sort=name%20'] as const)('falls back to the most played for the order in %s', (search) => {
    expect(readListState(search, STYLES).sort).toBe('plays');
  });

  it.each(['?style=Rhythm', '?style=shooter', '?style=', '?style=Shooter%20', '?style=Cards'] as const)(
    'shows every style for the unknown style in %s',
    (search) => {
      expect(readListState(search, STYLES).style).toBe('');
    },
  );

  it('knows no style when the record has none', () => {
    expect(readListState('?style=Shooter', []).style).toBe('');
  });
});

describe('writeListState', () => {
  it('leaves the defaults out', () => {
    expect(writeListState('', state())).toBe('');
    expect(writeListState('?q=old&sort=name&style=Shooter', state())).toBe('');
    expect(writeListState('', state({ sort: 'plays' }))).toBe('');
  });

  it('leaves a blank search out', () => {
    expect(writeListState('?q=old', state({ q: '   ' }))).toBe('');
  });

  it('writes the search, the order and the style', () => {
    expect(writeListState('', state({ q: 'kites', sort: 'name', style: 'Shooter' }))).toBe('?q=kites&sort=name&style=Shooter');
    expect(writeListState('', state({ sort: 'recent' }))).toBe('?sort=recent');
    expect(writeListState('', state({ style: 'Cards & dice' }))).toBe('?style=Cards+%26+dice');
  });

  it('keeps the other parameters', () => {
    expect(writeListState('?theme=dark&density=compact&range=2024', state())).toBe('?theme=dark&density=compact&range=2024');
    expect(writeListState('?theme=dark&density=compact&range=2024', state({ q: 'half pipe' }))).toBe('?theme=dark&density=compact&range=2024&q=half+pipe');
    expect(writeListState('?q=old&theme=dark&sort=name', state({ q: 'new' }))).toBe('?q=new&theme=dark');
  });

  it.each([
    state(),
    state({ q: 'kites' }),
    state({ q: ' two  words ' }),
    state({ q: 'a&b=c#d+e%f?g' }),
    state({ q: 'Café' }),
    state({ sort: 'recent' }),
    state({ sort: 'newest' }),
    state({ sort: 'name' }),
    state({ style: 'Shooter' }),
    state({ style: 'Cards & dice' }),
    state({ q: 'kites', sort: 'newest', style: 'Co-op puzzle' }),
  ] as const)('writes a query that reads back as the same state: %o', (written) => {
    expect(readListState(writeListState('', written), STYLES)).toEqual(written);
    expect(readListState(writeListState('?theme=light&q=old&style=Shooter&sort=name', written), STYLES)).toEqual(written);
  });
});

describe('listGames', () => {
  it('shows every game in the order they came in, without a search or a style', () => {
    expect(listGames(GAMES, state())).toEqual([...GAMES]);
    expect(listGames(GAMES, state({ q: '   ' }))).toEqual([...GAMES]);
  });

  it('shows the games of one style', () => {
    expect(names(listGames(GAMES, state({ style: 'Cards & dice' })))).toEqual(['Paper Kites', '404: Daybreak']);
    expect(names(listGames(GAMES, state({ style: 'Co-op puzzle' })))).toEqual(['Mole Patrol']);
    expect(listGames(GAMES, state({ style: 'Rhythm' }))).toEqual([]);
  });

  it('tells apart two styles that differ in their capitals only', () => {
    const twins = [game('Tiny Tanks', { style: 'Shooter' }), game('Rope Bridge', { style: 'shooter' })];
    expect(names(listGames(twins, state({ style: 'Shooter' })))).toEqual(['Tiny Tanks']);
    expect(names(listGames(twins, state({ style: 'shooter' })))).toEqual(['Rope Bridge']);
  });

  it('finds a word in a name, a style, a mode, where it is played, a developer or a tag', () => {
    expect(names(listGames(GAMES, state({ q: 'arcade' })))).toEqual(['Tiny Tanks', 'Rope Bridge']);
    expect(names(listGames(GAMES, state({ q: 'DAYBREAK' })))).toEqual(['404: Daybreak']);
    expect(names(listGames(GAMES, state({ q: 'dice' })))).toEqual(['Paper Kites', '404: Daybreak']);
    expect(names(listGames(GAMES, state({ q: 'party' })))).toEqual(['Paper Kites']);
    expect(names(listGames(GAMES, state({ q: 'browser' })))).toEqual(['Paper Kites']);
    expect(names(listGames(GAMES, state({ q: 'quiet' })))).toEqual(['Owl Post']);
    expect(listGames(GAMES, state({ q: 'zzzz' }))).toEqual([]);
  });

  it('wants every word of a search, in any order and across fields', () => {
    expect(names(listGames(GAMES, state({ q: 'co-op physics' })))).toEqual(['Rope Bridge']);
    expect(names(listGames(GAMES, state({ q: 'physics co-op' })))).toEqual(['Rope Bridge']);
    expect(names(listGames(GAMES, state({ q: '  lantern   tanks ' })))).toEqual(['Tiny Tanks']);
    expect(listGames(GAMES, state({ q: 'tanks digging' }))).toEqual([]);
  });

  it('applies the style and the search together', () => {
    expect(names(listGames(GAMES, state({ q: 'co-op' })))).toEqual(['Mole Patrol', 'Rope Bridge']);
    expect(names(listGames(GAMES, state({ q: 'co-op', style: 'Shooter' })))).toEqual(['Rope Bridge']);
    expect(listGames(GAMES, state({ q: 'arcade', style: 'Cards & dice' }))).toEqual([]);
  });

  it.each([
    ['plays', ['Tiny Tanks', 'Mole Patrol', 'Paper Kites', 'Rope Bridge', '404: Daybreak', 'Owl Post']],
    // Mole Patrol and Paper Kites were last played on the same day: the more played one first.
    ['recent', ['Owl Post', 'Mole Patrol', 'Paper Kites', 'Tiny Tanks', 'Rope Bridge', '404: Daybreak']],
    // Paper Kites and Rope Bridge were first played on the same day.
    ['newest', ['Owl Post', 'Paper Kites', 'Rope Bridge', 'Mole Patrol', 'Tiny Tanks', '404: Daybreak']],
    ['name', ['404: Daybreak', 'Mole Patrol', 'Owl Post', 'Paper Kites', 'Rope Bridge', 'Tiny Tanks']],
  ] as const)('puts the games in the order "%s"', (sort, expected) => {
    expect(names(listGames(GAMES, state({ sort })))).toEqual(expected);
  });

  it.each(['recent', 'newest'] as const)('keeps the more played game first among games of the same day, whatever their names (%s)', (sort) => {
    const dates = ['2024-05-04', '2025-05-03'];
    // By name they would come the other way round.
    const tied = [game('Tiny Tanks', { rank: 1, plays: 3, dates }), game('Rope Bridge', { rank: 2, plays: 2, dates }), game('Glass Harbor', { rank: 3, plays: 2, dates })];
    expect(names(listGames(tied, state({ sort })))).toEqual(['Tiny Tanks', 'Rope Bridge', 'Glass Harbor']);
  });

  it('sorts what the filter left', () => {
    expect(names(listGames(GAMES, state({ style: 'Shooter', sort: 'name' })))).toEqual(['Owl Post', 'Rope Bridge', 'Tiny Tanks']);
    expect(names(listGames(GAMES, state({ q: 'arcade', sort: 'newest' })))).toEqual(['Rope Bridge', 'Tiny Tanks']);
  });

  it.each(['plays', 'recent', 'newest', 'name'] as const)('leaves the list it was given as it was (%s)', (sort) => {
    const given = Object.freeze([...GAMES]);
    const before = names(given);
    const shown = listGames(given, state({ sort }));
    expect(names(given)).toEqual(before);
    expect(shown).not.toBe(given);
    // What it returns is the caller's own list.
    shown.reverse();
    expect(names(given)).toEqual(before);
  });
});

describe('countLine', () => {
  it('counts the games and those with art while every game is shown', () => {
    expect(countLine(24, 24, 19, state())).toBe('24 games, 19 with box art from Steam');
    expect(countLine(1284, 1284, 1002, state())).toBe('1,284 games, 1,002 with box art from Steam');
  });

  it('says nothing about art when no game has any', () => {
    expect(countLine(24, 24, 0, state())).toBe('24 games');
  });

  it('counts a search that matches every game like no search', () => {
    expect(countLine(24, 24, 19, state({ q: 'e' }))).toBe('24 games, 19 with box art from Steam');
  });

  it('says how many of the games a search shows', () => {
    expect(countLine(5, 24, 19, state({ q: 'kites' }))).toBe('5 of 24 games');
    expect(countLine(0, 24, 19, state({ q: 'zzzz' }))).toBe('0 of 24 games');
  });

  it('names the style a chip picked', () => {
    expect(countLine(9, 24, 19, state({ style: 'Cards & dice' }))).toBe('9 of 24 games · Cards & dice');
    expect(countLine(24, 24, 19, state({ style: 'Shooter' }))).toBe('24 games · Shooter');
  });

  it('names the style, not the search, when both narrow the list', () => {
    expect(countLine(1, 24, 19, state({ q: 'kites', style: 'Shooter' }))).toBe('1 of 24 games · Shooter');
    expect(countLine(0, 24, 19, state({ q: 'zzzz', style: 'Shooter' }))).toBe('0 of 24 games · Shooter');
  });

  it('reads right for a record of one game, and of none', () => {
    expect(countLine(1, 1, 1, state())).toBe('1 game, 1 with box art from Steam');
    expect(countLine(1, 1, 0, state())).toBe('1 game');
    expect(countLine(0, 1, 1, state({ q: 'zzzz' }))).toBe('0 of 1 game');
    expect(countLine(0, 0, 0, state())).toBe('0 games');
  });
});

describe('the empty state', () => {
  it('says what to try', () => {
    expect(EMPTY_TEXT).toBe('No game matches that search. Try a style, a tag or part of a name.');
  });
});

describe('isDensity', () => {
  it.each(['cards', 'tiles', 'compact'] as const)('knows %s', (value) => {
    expect(isDensity(value)).toBe(true);
  });

  it.each(['Cards', 'rows', 'compact ', '', null, undefined] as const)('refuses %o', (value) => {
    expect(isDensity(value)).toBe(false);
  });
});

describe('startDensity', () => {
  it('takes the density in the address first', () => {
    expect(startDensity('compact', 'tiles', true)).toBe('compact');
    expect(startDensity('cards', 'compact', true)).toBe('cards');
  });

  it('takes the remembered density when the address names none', () => {
    expect(startDensity(null, 'compact', false)).toBe('compact');
    expect(startDensity(null, 'cards', true)).toBe('cards');
  });

  it('starts in tiles on a narrow screen and in cards on a wide one', () => {
    expect(startDensity(null, null, true)).toBe('tiles');
    expect(startDensity(null, null, false)).toBe('cards');
  });

  it('ignores values that are no density', () => {
    expect(startDensity('huge', 'compact', false)).toBe('compact');
    expect(startDensity('huge', 'Tiles', true)).toBe('tiles');
    expect(startDensity('', '', false)).toBe('cards');
  });
});

describe('yearCounts', () => {
  it('counts the sessions of each of the years', () => {
    expect(yearCounts(['2021-03-06', '2021-11-20', '2023-01-07'], ['2020', '2021', '2022', '2023'])).toEqual([0, 2, 0, 1]);
  });

  it('counts nothing for a game without dates, and leaves out a date in none of the years', () => {
    expect(yearCounts([], ['2020', '2021'])).toEqual([0, 0]);
    expect(yearCounts(['2019-12-28', '2021-01-02'], ['2020', '2021'])).toEqual([0, 1]);
    expect(yearCounts(['2021-01-02'], [])).toEqual([]);
  });
});

describe('yearLabelStep', () => {
  it.each([
    [0, 1],
    [1, 1],
    [7, 1],
    [8, 1],
    [9, 2],
    [16, 2],
    [17, 3],
  ] as const)('for %i years prints every year in %i', (years, step) => {
    expect(yearLabelStep(years)).toBe(step);
  });
});

describe('showsYearLabel', () => {
  const labelled = (years: number): number[] => Array.from({ length: years }, (unused, index) => index).filter((index) => showsYearLabel(index, years));

  it('prints every year up to eight', () => {
    expect(labelled(1)).toEqual([0]);
    expect(labelled(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(labelled(8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('prints every second year from nine on, counted back from the newest', () => {
    expect(labelled(9)).toEqual([0, 2, 4, 6, 8]);
    expect(labelled(10)).toEqual([1, 3, 5, 7, 9]);
    expect(labelled(16)).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
  });

  it('prints every third year from seventeen on', () => {
    expect(labelled(17)).toEqual([1, 4, 7, 10, 13, 16]);
  });
});

describe('shortYear', () => {
  it('keeps the last two digits after an apostrophe', () => {
    expect(shortYear('2020')).toBe('’20');
    expect(shortYear('2009')).toBe('’09');
  });
});

describe('sessionWord', () => {
  it('is singular for one session only', () => {
    expect(sessionWord(1)).toBe('session');
    expect(sessionWord(0)).toBe('sessions');
    expect(sessionWord(2)).toBe('sessions');
    expect(sessionWord(15)).toBe('sessions');
  });
});

describe('kindLine', () => {
  it('joins the style and the mode', () => {
    expect(kindLine(TANKS)).toBe('Shooter · Competitive');
  });

  it('is the style alone for a game with no mode', () => {
    expect(kindLine(DAYBREAK)).toBe('Cards & dice');
  });
});

describe('whenLines', () => {
  it.each(['plays', 'recent', 'name'] as const)('says when the game was last played (%s)', (sort) => {
    expect(whenLines(TANKS, sort, TODAY)).toEqual(['Last played', '17 months ago']);
    expect(whenLines(DAYBREAK, sort, TODAY)).toEqual(['Last played', '6 years ago']);
  });

  it('says when it was first played, when the newest come first', () => {
    expect(whenLines(TANKS, 'newest', TODAY)).toEqual(['First played', 'Mar 6, 2021']);
    expect(whenLines(DAYBREAK, 'newest', TODAY)).toEqual(['First played', 'Sep 12, 2020']);
  });

  it('gives the date of a last session dated after today', () => {
    // The server counts 0 days for such a date, which would read "today".
    expect(whenLines(game('Glass Harbor', { dates: ['2062-02-10'], daysSince: 0 }), 'plays', TODAY)).toEqual(['Last played', 'Feb 10, 2062']);
    expect(whenLines(game('Glass Harbor', { dates: [TODAY], daysSince: 0 }), 'plays', TODAY)).toEqual(['Last played', 'today']);
  });
});

describe('tileLine', () => {
  it.each(['plays', 'recent', 'name'] as const)('counts the sessions and says how long ago the last one was, in two parts (%s)', (sort) => {
    expect(tileLine(TANKS, sort, TODAY)).toEqual(['15 sessions', '17 months ago']);
    expect(tileLine(game('Glass Harbor', { daysSince: 800 }), sort, TODAY)).toEqual(['1 session', '2 years ago']);
  });

  it('says since when, when the newest come first', () => {
    expect(tileLine(TANKS, 'newest', TODAY)).toEqual(['15 sessions since Mar 2021']);
  });

  it('gives the month of a single session: nothing has gone on since', () => {
    expect(tileLine(DAYBREAK, 'newest', TODAY)).toEqual(['1 session, Sep 2020']);
  });

  it('is the count alone for a last session dated after today', () => {
    expect(tileLine(game('Glass Harbor', { plays: 2, dates: ['2024-01-06', '2062-02-10'], daysSince: 0 }), 'plays', TODAY)).toEqual(['2 sessions']);
  });

  it('is the count alone for a game without dates', () => {
    expect(tileLine(game('Glass Harbor', { dates: [] }), 'newest', TODAY)).toEqual(['1 session']);
  });
});

describe('compactLine', () => {
  it('adds the style to what a tile says', () => {
    expect(compactLine(TANKS, 'plays', TODAY)).toEqual(['15 sessions', '17 months ago', 'Shooter']);
    expect(compactLine(game('Glass Harbor', { daysSince: 800, style: 'Cards & dice' }), 'recent', TODAY)).toEqual(['1 session', '2 years ago', 'Cards & dice']);
    for (const sort of ['plays', 'recent', 'newest', 'name'] as const) expect(compactLine(TANKS, sort, TODAY)).toEqual([...tileLine(TANKS, sort, TODAY), 'Shooter']);
  });

  it('has no empty part for an empty style', () => {
    expect(compactLine(game('Glass Harbor', { daysSince: 800, style: '' }), 'plays', TODAY)).toEqual(['1 session', '2 years ago']);
  });
});

describe('yearTip', () => {
  it.each([
    [0, '2023: 0 sessions'],
    [1, '2023: 1 session'],
    [5, '2023: 5 sessions'],
  ] as const)('for %i sessions reads "%s"', (sessions, expected) => {
    expect(yearTip('2023', sessions)).toBe(expected);
  });
});

describe('the wording, whatever the order', () => {
  it.each(['plays', 'recent', 'newest', 'name'] as const)('never says "plays" (%s)', (sort) => {
    const words = [whenLines(TANKS, sort, TODAY).join(' '), ...tileLine(TANKS, sort, TODAY), ...compactLine(TANKS, sort, TODAY), yearTip('2023', 2), sessionWord(2)].join(' ');
    expect(words).not.toMatch(/\bplays?\b/);
  });
});
