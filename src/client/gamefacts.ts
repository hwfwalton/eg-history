// A game's page in words and lookups: the game an address names, its neighbours in most-played
// order, its sessions, which hero it gets, and every sentence and label the page prints. Pure: no DOM.
//
// The record's figures come computed from the server (../types.ts); nothing here recounts them.

import type { GameRun, GameView, SessionView, SimilarGames } from '../types.ts';
import { lastPlayedAgo, siteName } from './data.ts';
import { count, dateOfDay, dayNumber, dotted, formatDate, formatDay, formatMonth, formatSpan, nthTime, plural } from './format.ts';
import type { StripScale } from './scale.ts';

/** The game at an address. */
export function findGame(games: readonly GameView[], slug: string): GameView | undefined {
  return games.find((game) => game.slug === slug);
}

/** The games one place up and one place down in most-played order. */
export function neighbours(games: readonly GameView[], game: GameView): { previous?: GameView; next?: GameView } {
  // The list is in rank order and a rank counts from 1, so the game itself is at rank - 1.
  return { previous: game.rank >= 2 ? games[game.rank - 2] : undefined, next: games[game.rank] };
}

/** The game's Played sessions, oldest first (the order of the record). */
export function gameSessions(sessions: readonly SessionView[], name: string): SessionView[] {
  return sessions.filter((session) => session.status === 'Played' && session.games.some((entry) => entry.name === name));
}

/** Which hero a game gets: its wide art, its banner on a blur, or a plain tinted band. */
export function heroKind(game: GameView): 'art' | 'banner' | 'plain' {
  if (game.steam?.hero) return 'art';
  return game.steam?.banner ? 'banner' : 'plain';
}

/** A game played once gets its own wording nearly everywhere. */
function playedOnce(game: GameView): boolean {
  return game.plays === 1;
}

function firstDate(game: GameView): string {
  return game.dates[0] ?? '';
}

function lastDate(game: GameView): string {
  return game.dates.at(-1) ?? '';
}

export interface StatTile {
  label: string;
  value: string;
  /** A small word after the value ("sessions"). */
  unit?: string;
  note: string;
}

/** The stat tiles: three for a game played once, three or four (with a run of two or more) otherwise. */
export function statTiles(game: GameView, all: { played: number; onePlayGames: number }, today: string): StatTile[] {
  const since = lastPlayedAgo(game, today);
  if (playedOnce(game)) {
    return [
      {
        label: 'Times played',
        value: 'Once',
        note: all.onePlayGames === 1 ? 'the only game played once' : `one of ${count(all.onePlayGames)} games played once`,
      },
      { label: 'Date played', value: formatDate(firstDate(game)), note: game.firstSession ?? '' },
      // A session dated after today has no "ago": the tile then says when, rather than nothing.
      { label: 'Last played', value: since || formatDate(lastDate(game)), note: 'the only time so far' },
    ];
  }
  const tiles: StatTile[] = [
    { label: 'Times played', value: count(game.plays), note: `of ${count(all.played)} sessions` },
    { label: 'First played', value: formatDate(firstDate(game)), note: game.firstSession ?? '' },
    { label: 'Last played', value: formatDate(lastDate(game)), note: since },
  ];
  if (game.run) tiles.push({ label: 'Most in a row', value: count(game.longestRun), unit: 'sessions', note: runNote(game.run, game.longestRun) });
  return tiles;
}

/** Which sessions a run was: "MG186 to MG188", "most recently MG184 and MG185"; its dates when a session has no name. */
export function runNote(run: GameRun, length: number): string {
  const { fromSession, toSession } = run;
  const which = fromSession && toSession ? `${fromSession} ${length === 2 ? 'and' : 'to'} ${toSession}` : formatSpan(run.from, run.to);
  return run.times > 1 ? `most recently ${which}` : which;
}

/** The timeline's title: the chart's main point in words. */
export function timelineTitle(game: GameView): string {
  if (playedOnce(game)) return `Played once, on ${formatDate(firstDate(game))}`;
  const sessions = plural(game.plays, 'session');
  const from = formatMonth(firstDate(game));
  const to = formatMonth(lastDate(game));
  return from === to ? `${sessions}, all in ${from}` : `${sessions} between ${from} and ${to}`;
}

/** The line under the timeline's title, in the parts it may wrap between (dottedLine puts the "·" between them). */
export function timelineSub(game: GameView, today: string): string[] {
  const since = lastPlayedAgo(game, today);
  if (playedOnce(game)) {
    const line = dotted(game.firstSession, since);
    return line ? [line] : [];
  }
  const parts = since ? [`Last played ${since}`] : [];
  if (game.longestRun >= 2) parts.push(`${parts.length > 0 ? 'up' : 'Up'} to ${count(game.longestRun)} sessions in a row`);
  return parts;
}

/** Where the time axis ends, in words: "today", or its last date when the record has a session dated after today. */
export function axisEnd(axis: StripScale | undefined, today: string): string {
  // The axis is never shorter than a day, so on the day of the first session it ends a day late.
  return axis && axis.end > Math.max(dayNumber(today), axis.start + 1) ? formatDate(dateOfDay(axis.end)) : 'today';
}

/** The chart in words, for the group's label. `end` is axisEnd's; `years` are the axis's years with the game's sessions in each. */
export function timelineText(game: GameView, axisStart: string, end: string, years: readonly { year: number; count: number }[]): string {
  const lead = `Timeline from ${formatDate(axisStart)} to ${end}.`;
  if (playedOnce(game)) return `${lead} ${game.name} was played once, on ${formatDate(firstDate(game))}.`;
  const perYear = years
    .filter((year) => year.count > 0)
    .map((year) => `${count(year.count)} in ${year.year}`)
    .join(', ');
  const times = `${game.name} was played ${count(game.plays)} times${perYear ? `: ${perYear}` : ''}.`;
  return `${lead} ${times} First on ${formatDate(firstDate(game))}, last on ${formatDate(lastDate(game))}.`;
}

/** A dot's tooltip row: ["Sun, Jun 19, 2022", "MG102 · 9th time"]. */
export function sessionTip(session: SessionView, play: number): [value: string, label: string] {
  return [formatDay(session.date), dotted(session.session, nthTime(play))];
}

/** Under "Every session": "15 sessions, newest first", "Played only once". */
export function tableCaption(sessions: number): string {
  return sessions === 1 ? 'Played only once' : `${plural(sessions, 'session')}, newest first`;
}

const SIMILAR_CAPTIONS: Record<SimilarGames['by'], string> = {
  style: 'Same style, most played first',
  'style-tags': 'Same style, then games with shared Steam tags',
  tags: 'Games with shared Steam tags',
};

/** Why the games under "Similar games" are there. */
export function similarCaption(by: SimilarGames['by']): string {
  // The value arrives as JSON: one this page doesn't know gets no caption rather than a wrong one.
  return Object.hasOwn(SIMILAR_CAPTIONS, by) ? SIMILAR_CAPTIONS[by] : '';
}

/** A poster's sub-line, in the parts it may wrap between: ["8 sessions", "14 months ago"]. */
export function posterSub(game: GameView, today: string): string[] {
  const since = lastPlayedAgo(game, today);
  return since ? [plural(game.plays, 'session'), since] : [plural(game.plays, 'session')];
}

/** What the link button says: "Open on Steam", "Open example.org". Undefined when the game has no usable link. */
export function linkLabel(link: string | undefined): string | undefined {
  const site = link ? siteName(link) : undefined;
  if (!site) return undefined;
  return site === 'Steam' ? 'Open on Steam' : `Open ${site}`;
}

/** "No. 1 of 123 in most-played order" */
export function rankLine(rank: number, total: number): string {
  return `No. ${count(rank)} of ${count(total)} in most-played order`;
}

/** "Next · 10 sessions" */
export function neighbourLabel(which: 'Previous' | 'Next', game: GameView): string {
  return `${which} · ${plural(game.plays, 'session')}`;
}
