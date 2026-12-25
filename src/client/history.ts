// The History view: the dashboard of the record over time, for the range the address names
// ("?range=2024"; the whole record without one). It is the page at "/".
//
// The view is built once and kept while the visitor looks at the Games views (main.ts), so its
// tables keep their search, their filters and their extra rows. Only the range is read again from
// the address each time the view is shown.

import type { HistoryData, Slice } from '../types.ts';
import type { Ctx, Section } from './card.ts';
import { costCard, modesCard, mostPlayedCard, stylesCard, yearsCard } from './charts.ts';
import { ALL_KEY, gamesByName, pickSlice, sessionIndex, sessionsIn } from './data.ts';
import { h } from './dom.ts';
import { playHistoryCard, stylesByYearCard, weeksCard } from './grids.ts';
import { lastSessionCard } from './latest.ts';
import { milestonesCard, mountRangeBar, numbersSection, overdueCard } from './page.ts';
import { pageTitle } from './route.ts';
import type { View } from './router.ts';
import { gamesCard, sessionsCard } from './tables.ts';
import { hideTip, resetMarks } from './tooltip.ts';

const RANGE_PARAM = 'range';

function readRange(): string | null {
  return new URLSearchParams(location.search).get(RANGE_PARAM);
}

/** Keeps the selected range in the address, so a link to the page opens on the same view. */
function writeRange(key: string): void {
  try {
    const url = new URL(location.href);
    if (key === ALL_KEY) url.searchParams.delete(RANGE_PARAM);
    else url.searchParams.set(RANGE_PARAM, key);
    history.replaceState(history.state, '', url);
  } catch {
    // The page works the same without it.
  }
}

/** The History view: the dashboard of the selected range. Built once and kept (main.ts). */
export function historyView(data: HistoryData): View {
  const title = pageTitle(data.title);

  const first = pickSlice(data.slices, readRange());
  if (data.sessions.length === 0 || !first) {
    return { el: h('p', { class: 'status', id: 'status', attrs: { role: 'status' } }, 'No sessions recorded yet.'), title };
  }
  let slice: Slice = first;

  const games = gamesByName(data.games);
  const ctx: Ctx = {
    data,
    game: (name) => games.get(name),
    findSession: sessionIndex(data.sessions),
    showGame: (name) => goToSessions((rows) => rows.some((row) => row.games.some((game) => game.name === name)), () => sessions.showGame(name)),
    showStyle: (style) => goToSessions((rows) => rows.some((row) => row.styles.includes(style)), () => sessions.showStyle(style)),
    showEverything: () => setRange(ALL_KEY),
  };

  const sessions = sessionsCard(ctx);
  const sections: Section[] = [
    numbersSection(ctx),
    lastSessionCard(ctx),
    mostPlayedCard(ctx),
    stylesCard(ctx),
    costCard(),
    modesCard(ctx),
    overdueCard(ctx),
    playHistoryCard(ctx),
    yearsCard(ctx),
    stylesByYearCard(ctx),
    milestonesCard(ctx),
    weeksCard(ctx),
    sessions,
    gamesCard(ctx),
  ];

  const rangeRoot = document.getElementById('range');
  const rangeBar = rangeRoot ? mountRangeBar(rangeRoot, data.slices, (key) => setRange(key)) : undefined;

  function refresh(): void {
    hideTip();
    rangeBar?.select(slice);
    for (const section of sections) section.update(slice);
  }

  function setRange(key: string): void {
    const next = pickSlice(data.slices, key);
    if (!next || next === slice) return;
    slice = next;
    writeRange(slice.key);
    refresh();
  }

  /**
   * Narrows the sessions table and goes there. A game picked from a whole-record card may have no
   * session in the selected range: then the range widens to the whole record instead of showing nothing.
   */
  function goToSessions(inRange: (rows: ReturnType<typeof sessionsIn>) => boolean, narrow: () => void): void {
    if (!inRange(sessionsIn(data.sessions, slice))) setRange(ALL_KEY);
    narrow();
    sessions.el.scrollIntoView();
    sessions.el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }

  /** Whether the sections have been drawn: the first show draws them, once. */
  let drawn = false;
  const el = h('div', { class: 'grid' }, ...sections.map((section) => section.el));

  return {
    el,
    title,
    // No heading of its own: <main> takes focus when the view is reached by a link (router.ts).
    shown() {
      // First, because selecting a range reads the chips' positions to keep the selected one in sight
      // (page.ts), and a hidden bar measures as nothing.
      if (rangeRoot) rangeRoot.hidden = false;
      // The range the address names; the whole record when it names none.
      const next = pickSlice(data.slices, readRange()) ?? slice;
      if (!drawn || next !== slice) {
        drawn = true;
        slice = next;
        refresh();
      } else {
        // Nothing is redrawn when the view comes back as it was left: a redraw would take the sessions
        // table back to its first rows, and the scroll offset the router remembered would point elsewhere.
        rangeBar?.select(slice);
      }
    },
    leave() {
      // The range filter is History's alone.
      if (rangeRoot) rangeRoot.hidden = true;
      // The view is kept: a chart mark under the pointer now would still be marked when it comes back.
      resetMarks(el);
    },
  };
}
