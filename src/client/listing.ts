// The games list's logic: the state it keeps in the address, which games that state shows and in
// what order, the density a visit starts in, and every piece of wording. Pure: no DOM.
//
// gamelist.ts draws what these functions say.

import type { GameView } from '../types.ts';
import { lastPlayedAgo, matchesGame, sortGames } from './data.ts';
import type { IconName } from './dom.ts';
import { count, dotted, formatDate, formatMonth, plural, shownOf } from './format.ts';

/** The list's orders: most sessions first, most recently played first, most recently first played first, by name. */
export type ListSort = 'plays' | 'recent' | 'newest' | 'name';

/** How much of each game the list shows. */
export type Density = 'cards' | 'tiles' | 'compact';

/** What the list shows, as kept in the address. */
export interface ListState {
  /** The search text as typed, on one line. */
  q: string;
  sort: ListSort;
  /** A style's name; '' for all styles. */
  style: string;
}

/** The orders, as the sort buttons list them. The first is the one a visit starts in, and is left out of the address. */
export const SORTS: readonly { key: ListSort; label: string }[] = [
  { key: 'plays', label: 'Most played' },
  { key: 'recent', label: 'Recently played' },
  { key: 'newest', label: 'Newest to the group' },
  { key: 'name', label: 'A–Z' },
];

export const DENSITIES: readonly { key: Density; label: string; icon: IconName }[] = [
  { key: 'cards', label: 'Cards', icon: 'cards' },
  { key: 'tiles', label: 'Tiles', icon: 'tiles' },
  { key: 'compact', label: 'Compact', icon: 'rows' },
];

const DEFAULT_SORT: ListSort = 'plays';

function isSort(value: string | null): value is ListSort {
  return SORTS.some((sort) => sort.key === value);
}

/** The state an address's query names: "?q=kites&sort=name&style=Shooter". Anything unknown falls back. */
export function readListState(search: string, styles: readonly string[]): ListState {
  const params = new URLSearchParams(search);
  const sort = params.get('sort');
  const style = params.get('style');
  return {
    // A search box holds one line and would run the words on both sides of a line break together.
    q: (params.get('q') ?? '').replace(/[\r\n]+/g, ' '),
    sort: isSort(sort) ? sort : DEFAULT_SORT,
    // Only a style the record has, spelled as the record spells it: anything else shows every style.
    style: style !== null && styles.includes(style) ? style : '',
  };
}

/** The query for a state, keeping the other parameters (theme, density): "" or "?q=…". Defaults are left out. */
export function writeListState(search: string, state: ListState): string {
  const params = new URLSearchParams(search);
  const put = (name: string, value: string, keep: boolean): void => {
    if (keep) params.set(name, value);
    else params.delete(name);
  };
  put('q', state.q, state.q.trim() !== '');
  put('sort', state.sort, state.sort !== DEFAULT_SORT);
  put('style', state.style, state.style !== '');
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** The games a state shows, in its order. Ties keep the order the games came in: most played first. */
export function listGames(games: readonly GameView[], state: ListState): GameView[] {
  const shown = games.filter((game) => (state.style === '' || game.style === state.style) && matchesGame(game, state.q));
  switch (state.sort) {
    case 'plays':
      // The record's own order.
      return shown;
    case 'recent':
      return sortGames(shown, 'last', 'desc');
    case 'newest':
      return sortGames(shown, 'first', 'desc');
    case 'name':
      return sortGames(shown, 'name', 'asc');
  }
}

/**
 * The line under the heading: "24 games, 19 with box art from Steam" while every game shows and no
 * style is picked, else "9 of 24 games · Cards & dice". `withArt` counts the games that have
 * the picture the list shows; with none, the line says nothing about art.
 */
export function countLine(shown: number, total: number, withArt: number, state: ListState): string {
  if (shown === total && state.style === '') {
    const games = plural(total, 'game');
    return withArt > 0 ? `${games}, ${count(withArt)} with box art from Steam` : games;
  }
  return dotted(shownOf(shown, total, 'game'), state.style);
}

export const EMPTY_TEXT = 'No game matches that search. Try a style, a tag or part of a name.';

export function isDensity(value: string | null | undefined): value is Density {
  return DENSITIES.some((density) => density.key === value);
}

/** The density a visit starts in: the address's, else the remembered one, else Tiles on a narrow screen and Cards otherwise. */
export function startDensity(fromAddress: string | null, stored: string | null, narrow: boolean): Density {
  if (isDensity(fromAddress)) return fromAddress;
  if (isDensity(stored)) return stored;
  return narrow ? 'tiles' : 'cards';
}

/** How many of a game's sessions fell in each of the record's years. */
export function yearCounts(dates: readonly string[], years: readonly string[]): number[] {
  return years.map((year) => dates.filter((date) => date.startsWith(`${year}-`)).length);
}

/** Every how many years the strip prints a year: 1 up to 8 years, then 2, 3… */
export function yearLabelStep(years: number): number {
  return Math.max(1, Math.ceil(years / 8));
}

/**
 * Whether the strip prints the label of the year at `index` (0 = the oldest) of `years`: every
 * yearLabelStep-th one, counted back from the newest, which always has its label.
 */
export function showsYearLabel(index: number, years: number): boolean {
  return (years - 1 - index) % yearLabelStep(years) === 0;
}

/** "’20" */
export function shortYear(year: string): string {
  return `’${year.slice(-2)}`;
}

/** Cards: the word after the large number of sessions: "sessions", "session" for one. */
export function sessionWord(sessions: number): string {
  return sessions === 1 ? 'session' : 'sessions';
}

/** Cards: "Shooter · Competitive"; the style alone for a game with no mode. */
export function kindLine(game: GameView): string {
  return dotted(game.style, game.mode);
}

/** Cards: ["Last played", "17 months ago"] (its date when that is after today), or ["First played", "Mar 4, 2023"] when sorted by Newest. */
export function whenLines(game: GameView, sort: ListSort, today: string): [label: string, value: string] {
  if (sort === 'newest') return ['First played', formatDate(game.dates[0] ?? '')];
  return ['Last played', lastPlayedAgo(game, today) || formatDate(game.dates.at(-1) ?? '')];
}

/**
 * Tiles: how often and when, in the parts the line may wrap between (dottedLine puts the "·" between
 * them): ["15 sessions", "17 months ago"]; sorted by Newest: ["15 sessions since Mar 2023"], or
 * ["1 session, Mar 2023"].
 */
export function tileLine(game: GameView, sort: ListSort, today: string): string[] {
  const sessions = plural(game.plays, 'session');
  const first = game.dates[0];
  if (sort === 'newest') return [first ? `${sessions}${game.plays === 1 ? ',' : ' since'} ${formatMonth(first)}` : sessions];
  return [sessions, lastPlayedAgo(game, today)].filter((part) => part !== '');
}

/** Compact: the same and the style: ["15 sessions", "17 months ago", "Shooter"]. */
export function compactLine(game: GameView, sort: ListSort, today: string): string[] {
  return [...tileLine(game, sort, today), game.style].filter((part) => part !== '');
}

/** A year column's tooltip: "2023: 5 sessions". */
export function yearTip(year: string, sessions: number): string {
  return `${year}: ${plural(sessions, 'session')}`;
}
