// The session history page: fetches the record once, fills what every view shares (the header, the
// section tabs, the footer) and hands the page to the router. The page has three views, chosen by
// the address: History at "/", the games list at "/games" and a game's page at "/games/<slug>".
// Everything shown is computed on the server (../types.ts); this script filters, sorts and draws.
//
// Every string in the data is untrusted text: it only ever reaches the page as a text node or as
// the value of an attribute named in the code (dom.ts). There is no innerHTML anywhere.

import type { HistoryData } from '../types.ts';
import { button, h } from './dom.ts';
import { count } from './format.ts';
import { gameListView } from './gamelist.ts';
import { gamePageView } from './gamepage.ts';
import { historyView } from './history.ts';
import { fillFooter, fillHeader } from './page.ts';
import { pageTitle } from './route.ts';
import type { Route } from './route.ts';
import { routeOfAddress, startRouter } from './router.ts';
import type { View } from './router.ts';
import { initTheme, themeControl } from './theme.ts';

const DATA_URL = '/api/history.json';

function byId(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function looksLikeHistory(value: unknown): value is HistoryData {
  if (typeof value !== 'object' || value === null) return false;
  const data = value as Record<string, unknown>;
  return ['sessions', 'games', 'slices', 'years', 'styles', 'overdue', 'milestones', 'notes'].every((key) => Array.isArray(data[key]));
}

function showStatus(app: HTMLElement, ...content: (Node | string)[]): void {
  app.replaceChildren(h('p', { class: 'status', id: 'status', attrs: { role: 'status' } }, ...content));
}

/** Marks the tab of the view on screen. A game's page belongs to Games without being the tab's own page. */
function markTabs(route: Route): void {
  const mark = (id: string, current: string | undefined): void => {
    const tab = byId(id);
    if (!tab) return;
    if (current) tab.setAttribute('aria-current', current);
    else tab.removeAttribute('aria-current');
  };
  mark('tab-history', route.view === 'history' ? 'page' : undefined);
  mark('tab-games', route.view === 'games' ? 'page' : route.view === 'game' ? 'true' : undefined);
}

/** Marks the tab of the address on screen, while no view is there to say which it is. */
function markTabsByAddress(): void {
  markTabs(routeOfAddress());
}

/** What the page is doing until the router has it: fetching the record, or showing that it couldn't. */
let waiting: 'loading' | 'failed' = 'loading';

/**
 * Back and Forward while no router is listening. The page's own entries in the tab's history outlive
 * a reload, so the address can change under "Loading…" or under "Couldn't load…": the tab marker
 * follows it, and a load that failed is tried again, as a page load of the new address would. (One
 * still under way shows the view of the address it finds when it is done.)
 */
function onEarlyPopState(): void {
  markTabsByAddress();
  const app = byId('app');
  if (app && waiting === 'failed') void load(app);
}

/** Fills the parts every view shares, then hands the page to the router. */
function start(app: HTMLElement, data: HistoryData): void {
  fillHeader(data);
  // The site's name is in the tab from here on, also if the first view cannot be shown; the router sets each view's own title.
  document.title = pageTitle(data.title);
  // The footer shows under every view.
  const footer = byId('notes');
  if (footer) fillFooter(footer, data);

  // The Games tab says how many games there are.
  const games = byId('tab-games-n');
  if (games && data.games.length > 0) {
    games.textContent = count(data.games.length);
    games.hidden = false;
  }

  let kept: View | undefined; // the History view is built once: it is the heavy one, and it keeps its tables' state
  const view = (route: Route): View =>
    route.view === 'history' ? (kept ??= historyView(data)) : route.view === 'games' ? gameListView(data) : gamePageView(data, route.slug);
  startRouter({ app, view, onChange: markTabs });
  // The router listens now: Back and Forward are its own.
  window.removeEventListener('popstate', onEarlyPopState);
}

async function load(app: HTMLElement): Promise<void> {
  waiting = 'loading';
  showStatus(app, 'Loading…');
  try {
    const response = await fetch(DATA_URL, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data: unknown = await response.json();
    if (!looksLikeHistory(data)) throw new Error('Unexpected data');
    start(app, data);
  } catch (err) {
    console.error('History page: loading failed', err);
    waiting = 'failed';
    showStatus(app, "Couldn't load the session history. ", button({ class: 'ghost', on: { click: () => void load(app) } }, 'Try again'));
  }
}

const theme = initTheme();
byId('theme')?.replaceChildren(themeControl(theme));
// The right tab is marked while "Loading…" shows.
markTabsByAddress();
window.addEventListener('popstate', onEarlyPopState);
const app = byId('app');
if (app) void load(app);
