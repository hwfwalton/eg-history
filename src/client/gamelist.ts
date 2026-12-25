// The games list, at "/games": every game the record has, as cards, tiles or compact rows, with a
// search, four orders and a filter by style of game.
//
// What the list shows (search, order, style) is kept in the address, so a reload, a shared link and
// Back from a game's page all bring the same list back: the view is built anew from the address each
// time. How much of each game it shows (the density) is the visitor's own choice, remembered in
// localStorage as the theme is; "?density=tiles" in the address wins for that visit and is not
// remembered.
//
// Which games show, in what order and with what words is decided in listing.ts, which is pure and
// tested. This module draws. Every game is one link, and the link is the whole item.

import type { GameView, HistoryData } from '../types.ts';
import { searchBox } from './card.ts';
import { ALL_KEY, pickSlice, whereLabel } from './data.ts';
import { button, h, icon } from './dom.ts';
import { count } from './format.ts';
import { artImage, dottedLine, gameAnchor, standIn } from './gameart.ts';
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
  yearTip,
} from './listing.ts';
import type { Density, ListSort } from './listing.ts';
import { pageTitle } from './route.ts';
import type { View } from './router.ts';

const STORAGE_KEY = 'history-density';
const DENSITY_PARAM = 'density';

/** Under this width a visit starts in Tiles. The stylesheet puts the style chips on one line at the same width. */
const NARROW = '(max-width: 639px)';

/**
 * How long after the last keystroke a search counts as typed: then it is written to the address (browsers
 * limit how often an address may be rewritten) and its count is announced.
 */
const TYPING_PAUSE = 250;

/** How far the focus ring reaches around a chip (the page's 2px outline, 2px away), and how far from the row's edge a chip brought into sight stops. */
const RING = 4;
const CHIP_ROOM = 16;

/** The density picked since the page was loaded. It is what holds when storage is switched off. */
let picked: Density | undefined;

function storedDensity(): Density | undefined {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isDensity(value) ? value : undefined;
  } catch {
    // Storage can be switched off; then the screen's width decides.
    return undefined;
  }
}

function rememberDensity(density: Density): void {
  picked = density;
  try {
    localStorage.setItem(STORAGE_KEY, density);
  } catch {
    // The choice still holds until the page is closed.
  }
}

function densityFromAddress(): string | null {
  return new URLSearchParams(location.search).get(DENSITY_PARAM);
}

/** A choice made on the page replaces the one in the address, or the address would win again on reload. */
function dropDensityFromAddress(): void {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has(DENSITY_PARAM)) return;
    url.searchParams.delete(DENSITY_PARAM);
    history.replaceState(history.state, '', url);
  } catch {
    // The address stays as it is.
  }
}

/** Marks the one pressed button of a group. */
function press<K>(buttons: ReadonlyMap<K, HTMLButtonElement>, key: K): void {
  for (const [candidate, el] of buttons) el.setAttribute('aria-pressed', String(candidate === key));
}

/**
 * The text of a button that is bold while it is pressed, in a box as wide as its bold form (the stylesheet
 * draws `data-text` invisibly for that): a press then never moves the buttons after it, nor the list.
 */
function steady(text: string, cls = ''): HTMLElement {
  return h('span', { class: `steady ${cls}`.trim(), attrs: { 'data-text': text } }, text);
}

/** One game in the list. Only its small print follows the order the list is in. */
interface Item {
  el: HTMLLIElement;
  setSort(sort: ListSort): void;
}

/**
 * A game's banner, or the stand-in of the same box: for a game Steam has no banner for, and in the
 * place of a banner that fails to load, so the item keeps its size either way.
 */
function art(game: GameView, density: Density): HTMLElement {
  const small = density === 'compact';
  const stand = (): HTMLElement =>
    small ? standIn(game.name, 'gl-art gl-stand is-small') : standIn(game.name, 'gl-art gl-stand', whereLabel(game));
  const banner = game.steam?.banner;
  // The compact thumbnail is 92px wide: the double-size file would be wasted on it.
  return banner ? artImage(banner, 'banner', { class: 'gl-art', lazy: true, sharp: !small, fallback: stand }) : stand();
}

/**
 * A card's small chart: one column per year of the record, one block per session of the game that
 * year. Hidden from assistive technology: read out inside each of the list's links it would be seven
 * numbers a game, and a game's page has them (its timeline and its table).
 */
function yearStrip(game: GameView, years: readonly string[]): HTMLElement {
  const counts = yearCounts(game.dates, years);
  return h(
    'span',
    { class: 'gl-years', attrs: { 'aria-hidden': 'true' } },
    ...years.map((year, index) => {
      const sessions = counts[index] ?? 0;
      return h(
        'span',
        { class: 'gl-year', attrs: { title: yearTip(year, sessions) } },
        ...Array.from({ length: sessions }, () => h('i', { class: 'gl-block' })),
        // A year without a printed label keeps the baseline its label would stand on.
        h('span', { class: 'gl-yl' }, showsYearLabel(index, years.length) ? shortYear(year) : null),
      );
    }),
  );
}

// Inside a link everything is a <span> (the stylesheet makes blocks of them), with a space between
// two pieces, so the link's name reads as separate words.

function cardItem(game: GameView, years: readonly string[], today: string): Item {
  const label = h('span', { class: 'gl-when-label' });
  const when = h('span', { class: 'gl-when' });
  const link = gameAnchor(
    game,
    { class: 'gl-item' },
    art(game, 'cards'),
    ' ',
    h(
      'span',
      { class: 'gl-body' },
      h('span', { class: 'gl-name ga-name' }, game.name),
      ' ',
      h('span', { class: 'gl-kind' }, kindLine(game)),
      ' ',
      h(
        'span',
        { class: 'gl-foot' },
        h(
          'span',
          { class: 'gl-nums' },
          h('span', { class: 'gl-plays' }, h('span', { class: 'gl-n' }, count(game.plays)), ' ', h('span', { class: 'gl-unit' }, sessionWord(game.plays))),
          ' ',
          label,
          ' ',
          when,
        ),
        ' ',
        yearStrip(game, years),
      ),
    ),
  );
  return {
    el: h('li', null, link),
    setSort(sort) {
      const [text, value] = whenLines(game, sort, today);
      label.textContent = text;
      when.textContent = value;
    },
  };
}

/** A tile or a compact row: the banner, the name and one line of small print. */
function lineItem(game: GameView, density: 'tiles' | 'compact', today: string): Item {
  let sub = h('span');
  const link = gameAnchor(
    game,
    { class: 'gl-item' },
    art(game, density),
    ' ',
    h('span', { class: 'gl-text' }, h('span', { class: 'gl-name ga-name' }, game.name), ' ', sub),
  );
  return {
    el: h('li', null, link),
    setSort(sort) {
      const line = dottedLine('span', 'gl-sub', density === 'tiles' ? tileLine(game, sort, today) : compactLine(game, sort, today));
      sub.replaceWith(line);
      sub = line;
    },
  };
}

/** The games list: every game the record has, as cards, tiles or compact rows. */
export function gameListView(data: HistoryData): View {
  const state = readListState(location.search, data.styles);
  let density = startDensity(densityFromAddress(), storedDensity() ?? picked ?? null, window.matchMedia(NARROW).matches);

  const years = data.years.map((year) => year.year);
  const total = data.games.length;
  // The picture the list shows is the banner: those are the games counted as having art.
  const withArt = data.games.filter((game) => game.steam?.banner !== undefined).length;

  // The router's focus target when the view is reached by a link in the page.
  const heading = h('h2', { id: 'gl-title', class: 'gl-title', attrs: { tabindex: -1 } }, "Every game we've played");
  // "9 of 24 games": the line on screen follows every key. Assistive technology gets the same line from a
  // status of its own, written when typing pauses, so a word typed is announced once and not key by key.
  const countEl = h('p', { class: 'gl-count', attrs: { 'aria-hidden': 'true' } });
  const statusEl = h('p', { class: 'sr-only', attrs: { role: 'status' } });

  const search = searchBox('Search games', 'Search game, style or tag', (value) => {
    state.q = value;
    render();
    settleSoon();
  });
  // The box starts out showing the search the address names: without this the list would be filtered
  // under an empty box, and the next keystroke would replace the search instead of adding to it.
  search.input.value = state.q;
  // Leaving the box (a click on a game does) or Enter: the address is right before anything else happens.
  search.input.addEventListener('change', () => settle());

  const sortButtons = new Map<ListSort, HTMLButtonElement>(
    SORTS.map(({ key, label }) => [key, button({ class: 'seg-btn', attrs: { 'aria-pressed': 'false' }, on: { click: () => setSort(key) } }, steady(label))]),
  );
  const densityButtons = new Map<Density, HTMLButtonElement>(
    DENSITIES.map(({ key, label, icon: name }) => [
      key,
      button({ class: 'seg-btn gl-density', attrs: { 'aria-pressed': 'false' }, on: { click: () => setDensity(key) } }, icon(name), steady(label)),
    ]),
  );

  // One chip per style, most sessions first as everywhere on the page, each with the number of games
  // of that style in the whole record: the counts don't follow the search. '' is "All styles".
  const styleGames = new Map<string, number>(pickSlice(data.slices, ALL_KEY)?.styles.map((entry) => [entry.style, entry.games]));
  const chip = (style: string, label: string, games: number): [string, HTMLButtonElement] => [
    style,
    button(
      { class: 'chip', attrs: { 'aria-pressed': 'false' }, on: { click: () => setStyle(style) } },
      steady(label),
      ' ',
      steady(count(games), 'gl-chip-n'),
    ),
  ];
  const chips = new Map<string, HTMLButtonElement>([
    chip('', 'All styles', total),
    ...data.styles.map((style) => chip(style, style, styleGames.get(style) ?? 0)),
  ]);
  const styles = h('div', { class: 'gl-styles', attrs: { role: 'group', 'aria-label': 'Style of game' } }, ...chips.values());

  const key = h('p', { class: 'gl-key' }, h('span', { class: 'gl-key-mark', attrs: { 'aria-hidden': 'true' } }), 'One block per session, by year');
  // The role is spelled out because the page's lists have no bullets, and without them Safari no longer calls a <ul> a list.
  const list = h('ul', { class: 'gl-list', attrs: { role: 'list' } });
  const empty = h('p', { class: 'gl-empty' }, EMPTY_TEXT);

  const el = h(
    'section',
    { class: 'gl', attrs: { 'aria-labelledby': 'gl-title' } },
    h(
      'div',
      { class: 'gl-bar' },
      h('div', { class: 'gl-head' }, heading, countEl, statusEl),
      search.el,
      h(
        'div',
        { class: 'gl-controls' },
        h('div', { class: 'seg-ctl gl-sort', attrs: { role: 'group', 'aria-label': 'Sort by' } }, ...sortButtons.values()),
        h('div', { class: 'seg-ctl', attrs: { role: 'group', 'aria-label': 'Density' } }, ...densityButtons.values()),
      ),
    ),
    styles,
    key,
    list,
    empty,
  );

  // A game's item is built the first time it is shown in a density and kept: a change of filter or
  // order moves the items it has, so no picture is loaded twice.
  const built: Record<Density, Map<string, Item>> = { cards: new Map(), tiles: new Map(), compact: new Map() };
  function itemOf(game: GameView): Item {
    const items = built[density];
    let item = items.get(game.slug);
    if (!item) {
      item = density === 'cards' ? cardItem(game, years, data.today) : lineItem(game, density, data.today);
      items.set(game.slug, item);
    }
    return item;
  }

  function render(): void {
    const shown = listGames(data.games, state);
    countEl.textContent = countLine(shown.length, total, withArt, state);

    const none = shown.length === 0;
    empty.hidden = !none;
    list.hidden = none;
    // The legend explains the cards' year strips.
    key.hidden = none || density !== 'cards';
    list.className = `gl-list is-${density}`;
    list.replaceChildren(
      ...shown.map((game) => {
        const item = itemOf(game);
        item.setSort(state.sort);
        return item.el;
      }),
    );
  }

  let left = false;
  let pending: number | undefined;

  /** Keeps search, order and style in the address, so a link to the page, a reload and Back open the same list. */
  function writeAddress(): void {
    // Once the view has been left, the address on screen is another view's.
    if (left) return;
    try {
      const query = writeListState(location.search, state);
      if (query === location.search) return;
      history.replaceState(history.state, '', location.pathname + query + location.hash);
    } catch {
      // The list works the same without it.
    }
  }

  /** A change is complete: announces the count line and writes the address. */
  function settle(): void {
    clearTimeout(pending);
    pending = undefined;
    // Only a line that changed is put in, so only a change is announced.
    if (statusEl.textContent !== countEl.textContent) statusEl.textContent = countEl.textContent;
    writeAddress();
  }

  function settleSoon(): void {
    clearTimeout(pending);
    pending = setTimeout(settle, TYPING_PAUSE);
  }

  /**
   * On a phone the chips are one row that scrolls sideways: brings a chip that the row's edge cuts, or
   * whose focus ring it would cut, into sight, without moving the page.
   */
  function reveal(target: HTMLElement | undefined): void {
    if (!target) return;
    const row = styles.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (box.left < row.left + RING) styles.scrollLeft -= row.left - box.left + CHIP_ROOM;
    else if (box.right > row.right - RING) styles.scrollLeft += box.right - row.right + CHIP_ROOM;
  }
  // A chip reached with Tab: a browser leaves one that is partly in sight where it is. Not for a chip
  // under the pointer, which must not move between the press and the release of the button.
  styles.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) reveal(event.target);
  });

  function setSort(sort: ListSort): void {
    if (sort === state.sort) return;
    state.sort = sort;
    press(sortButtons, sort);
    render();
    settle();
  }

  function setStyle(style: string): void {
    if (style === state.style) return;
    state.style = style;
    press(chips, style);
    reveal(chips.get(style));
    render();
    settle();
  }

  function setDensity(next: Density): void {
    rememberDensity(next);
    dropDensityFromAddress();
    if (next === density) return;
    density = next;
    press(densityButtons, next);
    render();
  }

  press(sortButtons, state.sort);
  press(densityButtons, density);
  press(chips, state.style);
  render();
  statusEl.textContent = countEl.textContent;

  return {
    el,
    title: pageTitle(data.title, 'Games'),
    heading,
    shown() {
      left = false;
      reveal(chips.get(state.style));
    },
    leave() {
      left = true;
      clearTimeout(pending);
      pending = undefined;
    },
  };
}
