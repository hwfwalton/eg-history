// The two session cards of a game's page: the dot timeline and the "Every session" table. They are
// built together because a dot and its row light up together, and from one list of sessions, so
// dot i and row i are the same session.
//
// The timeline is a chart of one series: where it puts things is worked out in timeline.ts, what it
// says in gamefacts.ts. The table right under it holds every value a dot shows.

import type { GameView, HistoryData, SessionView } from '../types.ts';
import { h, time } from './dom.ts';
import { count, dateOfDay, formatDate, formatDay } from './format.ts';
import { dottedLine, gameAnchor } from './gameart.ts';
import { axisEnd, gameSessions, sessionTip, tableCaption, timelineSub, timelineText, timelineTitle } from './gamefacts.ts';
import { percentOf, stripScale } from './scale.ts';
import type { StripScale } from './scale.ts';
import { layoutTimeline, nearestDot } from './timeline.ts';
import { interactiveMarks, tipCard } from './tooltip.ts';

/** A stacked dot sits this far above the one under it, on top of its own size (gamepage.css: --tl-step). */
const DOT_GAP = 3;
/** Where the lowest dot's share of the plot begins, above the plot's floor: its 4.5px less half the gap. */
const DOT_FLOOR = 3;
/** The keys that step along the timeline's one row. */
const STEP_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/** Which of the game's sessions a row was: the count the record keeps with the row. */
function playOf(session: SessionView, name: string, index: number): number {
  const play = session.games.find((entry) => entry.name === name)?.play;
  return play !== undefined && play > 0 ? play : index + 1;
}

/** The dot timeline: one dot per session on the record's time axis, with its title and legend. */
function timelineCard(game: GameView, sessions: readonly SessionView[], scale: StripScale, rows: readonly HTMLElement[], today: string): { el: HTMLElement; dots: HTMLElement[] } {
  const layout = layoutTimeline(
    sessions.map((session) => session.date),
    scale,
  );
  const axisStart = dateOfDay(scale.start);
  const end = axisEnd(scale, today);

  const years = layout.years.map((year) =>
    h(
      'div',
      // Shares of the axis as percentages: they add up to 100, so the columns fill the row.
      { class: `tl-year${year.sliver ? ' is-sliver' : ''}${year.labelled ? '' : ' is-unlabelled'}`, vars: { '--grow': (year.grow * 100).toFixed(4) } },
      h('span', { class: 'tl-space' }),
      h('span', { class: 'tl-yl' }, year.year),
      h('span', { class: 'tl-yn' }, year.count > 0 ? count(year.count) : null),
    ),
  );
  const flags = layout.flags.flatMap((flag) => {
    const low = flag.row === 1 ? ' is-low' : '';
    return [
      h('span', { class: `tl-flag is-${flag.side}${low}`, attrs: { 'aria-hidden': 'true' }, vars: { '--x': percentOf(flag.x) } }, formatDate(flag.date)),
      h('i', {
        class: `tl-pole${flag.side === 'centre' ? ' is-centre' : ''}${low}`,
        attrs: { 'aria-hidden': 'true' },
        vars: { '--x': percentOf(flag.x), '--n': flag.under },
      }),
    ];
  });
  // Oldest first, so a later session of a month is drawn over the one below it.
  const dots = layout.dots.map((dot, index) => h('i', { class: 'tl-dot', attrs: { 'data-r': 0, 'data-c': index }, vars: { '--x': percentOf(dot.x), '--k': dot.level } }));
  const plot = h('div', { class: 'tl-plot' }, ...flags, ...dots);
  const chart = h(
    'div',
    {
      class: layout.tight ? 'tl is-tight' : 'tl',
      attrs: { role: 'group', 'aria-label': `${timelineText(game, axisStart, end, layout.years)} The arrow keys step through the sessions.` },
      vars: { '--stack': layout.stack, '--tl-month': layout.month.toFixed(4) },
    },
    h('div', { class: 'tl-axis', attrs: { 'aria-hidden': 'true' } }, ...years),
    plot,
  );

  let hot: HTMLElement | undefined;
  interactiveMarks(chart, {
    // The whole plot is the target, never the 8px mark alone: a pointer anywhere over it reads the nearest session.
    nearest: (event) => {
      const dot = event.target instanceof Element ? event.target.closest<HTMLElement>('.tl-dot') : null;
      if (dot) return dot;
      const box = plot.getBoundingClientRect();
      const size = dots[0]?.getBoundingClientRect().height ?? 0;
      if (!(box.width > 0) || !(size > 0)) return null;
      const level = Math.max(0, Math.floor((box.bottom - event.clientY - DOT_FLOOR) / (size + DOT_GAP)));
      return dots[nearestDot(layout.dots, (event.clientX - box.left) / box.width, level)] ?? null;
    },
    content: (mark) => {
      const index = Number(mark.dataset['c']);
      const session = sessions[index];
      return session ? tipCard('', [sessionTip(session, playOf(session, game.name, index))]) : null;
    },
    // The active dot's row in the table is washed.
    onActive: (mark) => {
      hot?.classList.remove('is-hot');
      hot = mark ? rows[Number(mark.dataset['c'])] : undefined;
      hot?.classList.add('is-hot');
    },
  });
  // A key that cannot move (Home on the first dot, End on the last) is left to the browser by the shared
  // handler, which would scroll the page to its top or bottom, away from the chart being read.
  // With a modifier the key is a browser shortcut (Alt + Left: back), and stays one.
  chart.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target === chart && STEP_KEYS.has(event.key)) event.preventDefault();
  });

  const sub = timelineSub(game, today);
  const el = h(
    'section',
    { class: 'card tl-card', attrs: { 'aria-labelledby': 'tl-title' } },
    h('h3', { id: 'tl-title', class: 'tl-title' }, timelineTitle(game)),
    sub.length > 0 ? dottedLine('p', 'tl-sub', sub) : null,
    chart,
    h(
      'p',
      { class: 'tl-legend' },
      h('span', null, h('i', { class: 'tl-key', attrs: { 'aria-hidden': 'true' } }), 'One dot per session; sessions in the same month stack.'),
      ' ',
      h('span', null, `The axis runs from the group's first session (${formatDate(axisStart)}) to ${end}.`),
    ),
  );
  return { el, dots };
}

/** The table's columns: the header and the class that gives the column its share of the width. */
const COLUMNS: readonly (readonly [label: string, cls: string])[] = [
  ['No.', 'gp-c-no'],
  ['Session', 'gp-c-session'],
  ['Date', 'gp-c-date'],
  ['Start', 'gp-c-start'],
  ['Cost', 'gp-c-cost'],
  ['Notes', 'gp-c-notes'],
  ['Announced by', 'gp-c-by nowrap'],
];

/** One session of the game. Empty cells are empty: no dash. */
function sessionRow(session: SessionView, game: GameView, play: number, games: ReadonlyMap<string, GameView>): HTMLTableRowElement {
  const others = session.games.flatMap((entry) => (entry.name === game.name ? [] : (games.get(entry.name) ?? [])));
  const also =
    others.length > 0 ? h('div', { class: 'gp-also' }, 'Also played:', ...others.flatMap((other) => [' ', gameAnchor(other, null, other.name)])) : null;
  return h(
    'tr',
    null,
    // On a phone the header is out of sight, and the cells with a data-label print their column's name.
    h('td', { class: 'gp-no', attrs: { 'data-label': 'No.' } }, count(play)),
    h('td', { class: 'gp-session' }, session.session ? h('span', { class: 'gp-chip' }, session.session) : null),
    h('td', { class: 'gp-date nowrap' }, time(session.date, formatDay(session.date))),
    h('td', { class: 'gp-start nowrap' }, session.start),
    h('td', { class: 'gp-cost' }, session.cost),
    h('td', { class: 'gp-notes' }, session.notes, also),
    h('td', { class: 'gp-by', attrs: { 'data-label': 'Announced by' } }, session.announcedBy),
  );
}

/** "Every session": the game's sessions, newest first. `rows` are oldest first, as the dots are. */
function tableCard(rows: readonly HTMLElement[]): HTMLElement {
  const head = h('thead', null, h('tr', null, ...COLUMNS.map(([label, cls]) => h('th', { class: cls, attrs: { scope: 'col' } }, label))));
  const table = h('table', { class: 'tbl gp-ses' }, head, h('tbody', null, ...[...rows].reverse()));
  return h(
    'section',
    { class: 'card', attrs: { 'aria-labelledby': 'gp-ses-title' } },
    h('h3', { id: 'gp-ses-title', class: 'gp-h3' }, 'Every session'),
    h('p', { class: 'gp-cap' }, tableCaption(rows.length)),
    h('div', { class: 'scroll-x' }, table),
  );
}

/**
 * The game page's two session cards. They are built together because a dot and its row light up
 * together. There is no timeline when the record's first date can't be read: the table then stands alone.
 */
export function sessionCards(data: HistoryData, game: GameView, games: ReadonlyMap<string, GameView>): { timeline?: HTMLElement; table: HTMLElement } {
  const sessions = gameSessions(data.sessions, game.name);
  const rows = sessions.map((session, index) => sessionRow(session, game, playOf(session, game.name, index), games));
  const table = tableCard(rows);
  const scale = stripScale(data);
  if (!scale || sessions.length === 0) return { table };

  const { el: timeline, dots } = timelineCard(game, sessions, scale, rows, data.today);
  // A pointer on a row rings its dot. It opens no tooltip: the row already says everything the tooltip would.
  rows.forEach((row, index) => {
    const dot = dots[index];
    if (!dot) return;
    row.addEventListener('pointerenter', () => dot.classList.add('is-linked'));
    row.addEventListener('pointerleave', () => dot.classList.remove('is-linked'));
  });
  return { timeline, table };
}
