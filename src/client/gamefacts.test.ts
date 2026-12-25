import { describe, expect, it } from 'vitest';
import type { GameRun, GameView, SessionView } from '../types.ts';
import {
  axisEnd,
  findGame,
  gameSessions,
  heroKind,
  linkLabel,
  neighbourLabel,
  neighbours,
  posterSub,
  rankLine,
  runNote,
  sessionTip,
  similarCaption,
  statTiles,
  tableCaption,
  timelineSub,
  timelineText,
  timelineTitle,
} from './gamefacts.ts';
import { stripScale } from './scale.ts';

// Made-up record: "MG" sessions of games nobody has played.

function session(date: string, extra: Partial<SessionView> = {}): SessionView {
  return { date, day: 'Saturday', status: 'Played', games: [], planned: [], styles: [], auto: false, ...extra };
}

function game(name: string, extra: Partial<GameView> = {}): GameView {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { name, plays: 1, dates: ['2024-01-06'], daysSince: 800, longestRun: 1, style: 'Shooter', tags: [], slug, rank: 1, ...extra };
}

const SESSIONS: SessionView[] = [
  session('2023-12-30', { session: 'MG1', games: [{ name: 'Tiny Tanks', play: 1 }] }),
  session('2024-01-06', { session: 'MG2', games: [{ name: 'Mole Patrol', play: 1 }] }),
  session('2024-01-13', { status: 'No session' }),
  session('2024-01-20', {
    session: 'MG3',
    games: [
      { name: 'Tiny Tanks', play: 2 },
      { name: 'Mole Patrol', play: 2 },
    ],
  }),
  session('2024-01-27', { status: 'Cancelled', planned: ['Tiny Tanks'] }),
  session('2024-02-03', { status: 'Special', games: [{ name: 'Tiny Tanks', play: 0 }] }),
  session('2024-02-10', { session: 'MG4', games: [{ name: 'Tiny Tanks', play: 3 }] }),
];

const TODAY = '2026-03-16';

/** Played three times, most recently 17 months before the day it is seen. */
const TANKS = game('Tiny Tanks', {
  plays: 3,
  dates: ['2023-12-30', '2024-03-02', '2024-03-09'],
  daysSince: 522,
  firstSession: 'MG1',
  lastSession: 'MG11',
});
/** Played once, two years before the day it is seen. */
const MOLES = game('Mole Patrol', { firstSession: 'MG2' });

const RUN: GameRun = { from: '2024-03-02', to: '2024-03-09', fromSession: 'MG10', toSession: 'MG11', times: 1 };

const ART = { src: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/picture.jpg' };

describe('findGame', () => {
  const games = [game('Tiny Tanks'), game('Mole Patrol')];

  it('finds the game with the slug of the address', () => {
    expect(findGame(games, 'mole-patrol')).toBe(games[1]);
    expect(findGame(games, 'tiny-tanks')).toBe(games[0]);
  });

  it('finds nothing for another slug, and takes the slug as written', () => {
    expect(findGame(games, 'owl-post')).toBeUndefined();
    expect(findGame(games, 'Mole-Patrol')).toBeUndefined();
    expect(findGame(games, 'Mole Patrol')).toBeUndefined();
    expect(findGame(games, '')).toBeUndefined();
    expect(findGame([], 'mole-patrol')).toBeUndefined();
  });
});

describe('neighbours', () => {
  const first = game('Tiny Tanks', { rank: 1 });
  const middle = game('Mole Patrol', { rank: 2 });
  const last = game('Paper Kites', { rank: 3 });
  const games = [first, middle, last];

  it('gives the first game only the next one', () => {
    const { previous, next } = neighbours(games, first);
    expect(previous).toBeUndefined();
    expect(next).toBe(middle);
  });

  it('gives a game in the middle the games one place up and one place down', () => {
    const { previous, next } = neighbours(games, middle);
    expect(previous).toBe(first);
    expect(next).toBe(last);
  });

  it('gives the last game only the previous one', () => {
    const { previous, next } = neighbours(games, last);
    expect(previous).toBe(middle);
    expect(next).toBeUndefined();
  });

  it('gives the only game neither', () => {
    expect(neighbours([first], first)).toEqual({});
  });
});

describe('gameSessions', () => {
  const dates = (name: string): string[] => gameSessions(SESSIONS, name).map((row) => row.date);

  it("keeps the game's Played rows, oldest first", () => {
    // Not the Cancelled week that planned it, nor the Special session it was part of.
    expect(dates('Tiny Tanks')).toEqual(['2023-12-30', '2024-01-20', '2024-02-10']);
  });

  it('counts a session of two games for both', () => {
    expect(dates('Mole Patrol')).toEqual(['2024-01-06', '2024-01-20']);
    expect(gameSessions(SESSIONS, 'Mole Patrol')[1]).toBe(SESSIONS[3]);
  });

  it('is empty for a game that was never played, and leaves the list alone', () => {
    const before = [...SESSIONS];
    expect(gameSessions(SESSIONS, 'Owl Post')).toEqual([]);
    expect(gameSessions(SESSIONS, 'tiny tanks')).toEqual([]);
    expect(SESSIONS).toEqual(before);
  });
});

describe('heroKind', () => {
  it('is the wide art when Steam has it', () => {
    expect(heroKind(game('Tiny Tanks', { steam: { hero: ART, banner: ART, portrait: ART } }))).toBe('art');
  });

  it('is the banner when there is no wide art', () => {
    expect(heroKind(game('Tiny Tanks', { steam: { banner: ART, portrait: ART } }))).toBe('banner');
  });

  it('is plain without either, and without anything from Steam', () => {
    expect(heroKind(game('Tiny Tanks', { steam: { portrait: ART, description: 'Small tanks.' } }))).toBe('plain');
    expect(heroKind(game('Tiny Tanks'))).toBe('plain');
  });
});

describe('statTiles', () => {
  const all = { played: 1234, onePlayGames: 41 };

  it('gives a game with a run four tiles', () => {
    expect(statTiles({ ...TANKS, longestRun: 2, run: RUN }, all, TODAY)).toEqual([
      { label: 'Times played', value: '3', note: 'of 1,234 sessions' },
      { label: 'First played', value: 'Dec 30, 2023', note: 'MG1' },
      { label: 'Last played', value: 'Mar 9, 2024', note: '17 months ago' },
      { label: 'Most in a row', value: '2', unit: 'sessions', note: 'MG10 and MG11' },
    ]);
  });

  it('gives a game without a run three, and an empty note for a first session without a name', () => {
    expect(statTiles({ ...TANKS, firstSession: undefined }, all, TODAY)).toEqual([
      { label: 'Times played', value: '3', note: 'of 1,234 sessions' },
      { label: 'First played', value: 'Dec 30, 2023', note: '' },
      { label: 'Last played', value: 'Mar 9, 2024', note: '17 months ago' },
    ]);
  });

  it('words a game played once differently', () => {
    expect(statTiles(MOLES, all, TODAY)).toEqual([
      { label: 'Times played', value: 'Once', note: 'one of 41 games played once' },
      { label: 'Date played', value: 'Jan 6, 2024', note: 'MG2' },
      { label: 'Last played', value: '2 years ago', note: 'the only time so far' },
    ]);
  });

  it('says so when it is the only game played once', () => {
    expect(statTiles(MOLES, { played: 1234, onePlayGames: 1 }, TODAY)[0]?.note).toBe('the only game played once');
  });

  it('says "today" only of today: a last session dated after it gets its date alone', () => {
    // The server counts 0 days for such a date, which would read "today".
    expect(statTiles({ ...MOLES, daysSince: 0 }, all, '2024-01-05')[2]).toEqual({ label: 'Last played', value: 'Jan 6, 2024', note: 'the only time so far' });
    expect(statTiles({ ...TANKS, daysSince: 0 }, all, '2024-03-08')[2]).toEqual({ label: 'Last played', value: 'Mar 9, 2024', note: '' });
    expect(statTiles({ ...TANKS, daysSince: 0 }, all, '2024-03-09')[2]?.note).toBe('today');
  });
});

describe('runNote', () => {
  it('names both sessions of a run of two', () => {
    expect(runNote(RUN, 2)).toBe('MG10 and MG11');
  });

  it('names the ends of a longer run', () => {
    expect(runNote({ ...RUN, to: '2024-03-16', toSession: 'MG12' }, 3)).toBe('MG10 to MG12');
  });

  it('says which run it is when there were several of that length', () => {
    expect(runNote({ ...RUN, times: 3 }, 2)).toBe('most recently MG10 and MG11');
  });

  it("gives the run's dates when a session has no name", () => {
    expect(runNote({ ...RUN, to: '2024-03-16', toSession: undefined }, 3)).toBe('Mar 2 – Mar 16, 2024');
    expect(runNote({ from: '2023-12-30', to: '2024-01-06', toSession: 'MG2', times: 2 }, 2)).toBe('most recently Dec 30, 2023 – Jan 6, 2024');
    // Two sessions on one day.
    expect(runNote({ from: '2024-01-06', to: '2024-01-06', times: 1 }, 2)).toBe('Jan 6, 2024');
  });
});

describe('timelineTitle', () => {
  it('names the first and the last month', () => {
    expect(timelineTitle(TANKS)).toBe('3 sessions between Dec 2023 and Mar 2024');
  });

  it('names one month when every session was in it', () => {
    expect(timelineTitle(game('Tiny Tanks', { plays: 2, dates: ['2024-03-02', '2024-03-09'] }))).toBe('2 sessions, all in Mar 2024');
  });

  it('gives the date of a single session', () => {
    expect(timelineTitle(MOLES)).toBe('Played once, on Jan 6, 2024');
  });
});

describe('timelineSub', () => {
  it('says when it was last played, and how many sessions in a row', () => {
    expect(timelineSub({ ...TANKS, longestRun: 2, run: RUN }, TODAY)).toEqual(['Last played 17 months ago', 'up to 2 sessions in a row']);
  });

  it('leaves the run out when there was none', () => {
    expect(timelineSub(TANKS, TODAY)).toEqual(['Last played 17 months ago']);
  });

  it("gives a single session's name and how long ago it was", () => {
    expect(timelineSub(MOLES, TODAY)).toEqual(['MG2 · 2 years ago']);
    expect(timelineSub({ ...MOLES, firstSession: undefined }, TODAY)).toEqual(['2 years ago']);
  });

  it('leaves out what it cannot say about a session dated after today', () => {
    expect(timelineSub({ ...TANKS, daysSince: 0, longestRun: 2, run: RUN }, '2024-03-08')).toEqual(['Up to 2 sessions in a row']);
    expect(timelineSub({ ...TANKS, daysSince: 0 }, '2024-03-08')).toEqual([]);
    expect(timelineSub({ ...MOLES, daysSince: 0 }, '2024-01-05')).toEqual(['MG2']);
    expect(timelineSub({ ...MOLES, daysSince: 0, firstSession: undefined }, '2024-01-05')).toEqual([]);
  });
});

describe('axisEnd', () => {
  const axis = (lastDate: string, today: string) =>
    stripScale({ sessions: [session('2023-12-30')], games: [game('Tiny Tanks', { dates: ['2023-12-30', lastDate] })], today });

  it('is today', () => {
    expect(axisEnd(axis('2024-03-09', '2024-03-20'), '2024-03-20')).toBe('today');
    expect(axisEnd(axis('2024-03-20', '2024-03-20'), '2024-03-20')).toBe('today');
  });

  it('is today on the day of the very first session, when the axis is a day longer than the record', () => {
    expect(axisEnd(axis('2023-12-30', '2023-12-30'), '2023-12-30')).toBe('today');
  });

  it('is the last date when a session is dated after today', () => {
    expect(axisEnd(axis('2062-02-10', '2024-03-20'), '2024-03-20')).toBe('Feb 10, 2062');
  });
});

describe('timelineText', () => {
  it('names the end of an axis that runs past today', () => {
    expect(timelineText(MOLES, '2023-12-30', 'Feb 10, 2062', [])).toBe('Timeline from Dec 30, 2023 to Feb 10, 2062. Mole Patrol was played once, on Jan 6, 2024.');
  });

  it('lists the years that have sessions', () => {
    const years = [
      { year: 2023, count: 1 },
      { year: 2024, count: 2 },
      { year: 2025, count: 0 },
    ];
    expect(timelineText(TANKS, '2023-12-30', 'today', years)).toBe(
      'Timeline from Dec 30, 2023 to today. Tiny Tanks was played 3 times: 1 in 2023, 2 in 2024. First on Dec 30, 2023, last on Mar 9, 2024.',
    );
  });

  it('gives the date of a single session', () => {
    expect(timelineText(MOLES, '2023-12-30', 'today', [{ year: 2024, count: 1 }])).toBe('Timeline from Dec 30, 2023 to today. Mole Patrol was played once, on Jan 6, 2024.');
  });
});

describe('sessionTip', () => {
  it('gives the day, then the session and which time it was', () => {
    expect(sessionTip(session('2024-01-20', { session: 'MG3' }), 9)).toEqual(['Sat, Jan 20, 2024', 'MG3 · 9th time']);
  });

  it('copes with a session without a name', () => {
    expect(sessionTip(session('2024-01-20'), 1)).toEqual(['Sat, Jan 20, 2024', 'first time']);
  });
});

describe('tableCaption', () => {
  it('counts the sessions, or says there was one', () => {
    expect(tableCaption(15)).toBe('15 sessions, newest first');
    expect(tableCaption(2)).toBe('2 sessions, newest first');
    expect(tableCaption(1)).toBe('Played only once');
  });
});

describe('similarCaption', () => {
  it('says why the games are there', () => {
    expect(similarCaption('style')).toBe('Same style, most played first');
    expect(similarCaption('style-tags')).toBe('Same style, then games with shared Steam tags');
    expect(similarCaption('tags')).toBe('Games with shared Steam tags');
  });

  it('says nothing for a reason it does not know', () => {
    expect(similarCaption('constructor' as never)).toBe('');
  });
});

describe('posterSub', () => {
  it('comes in two parts, so the line can break between them', () => {
    expect(posterSub(game('Tiny Tanks', { plays: 8, daysSince: 430 }), TODAY)).toEqual(['8 sessions', '14 months ago']);
    expect(posterSub(MOLES, TODAY)).toEqual(['1 session', '2 years ago']);
  });

  it('is the count alone for a session dated after today', () => {
    expect(posterSub({ ...TANKS, daysSince: 0 }, '2024-03-08')).toEqual(['3 sessions']);
  });
});

describe('linkLabel', () => {
  it('names Steam, or the site', () => {
    expect(linkLabel('https://store.steampowered.com/app/1/')).toBe('Open on Steam');
    expect(linkLabel('https://www.example.org/play')).toBe('Open example.org');
  });

  it('is nothing without a usable link', () => {
    expect(linkLabel('not a link')).toBeUndefined();
    expect(linkLabel('javascript:alert(1)')).toBeUndefined();
    expect(linkLabel('')).toBeUndefined();
    expect(linkLabel(undefined)).toBeUndefined();
  });
});

describe('rankLine', () => {
  it('says where the game stands', () => {
    expect(rankLine(1, 123)).toBe('No. 1 of 123 in most-played order');
    expect(rankLine(1024, 1500)).toBe('No. 1,024 of 1,500 in most-played order');
  });
});

describe('neighbourLabel', () => {
  it("counts the neighbour's sessions", () => {
    expect(neighbourLabel('Next', game('Tiny Tanks', { plays: 10 }))).toBe('Next · 10 sessions');
    expect(neighbourLabel('Previous', MOLES)).toBe('Previous · 1 session');
  });
});
