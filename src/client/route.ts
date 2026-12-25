// The page's addresses and tab titles: which of its three views a path names, a game's path,
// whether a link leads to one of the views, and what the router does with a click on a link.
// Pure: no DOM.
//
// The address rule repeats the server's (../slug.ts): the page cannot import server code, because
// the server only serves this folder. route.test.ts checks that the two agree. Change them together.

/** The page's three views. */
export type Route = { view: 'history' } | { view: 'games' } | { view: 'game'; slug: string };

export const HISTORY_PATH = '/';
export const GAMES_PATH = '/games';
/** The longest slug in an address: the server's limit (../slug.ts). */
export const SLUG_MAX = 80;

/** Where a game's page lives: GAMES_PATH and a slash. */
const GAME_PREFIX = `${GAMES_PATH}/`;

/** A game's path: lower-case letters and digits, with single hyphens between them. */
const GAME_PATH = /^\/games\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** The address of a game's page. */
export function gamePath(slug: string): string {
  return `${GAME_PREFIX}${slug}`;
}

/**
 * The view a path names; undefined when it is none of the page's. The path is taken as written:
 * nothing is decoded, lower-cased or trimmed, so "/games/" and "/games/Tiny-Tanks" name no view.
 */
export function parseRoute(pathname: string): Route | undefined {
  if (pathname === HISTORY_PATH) return { view: 'history' };
  if (pathname === GAMES_PATH) return { view: 'games' };
  // The length first: a path can be thousands of characters long, and the pattern needn't read them.
  if (pathname.length > GAME_PREFIX.length + SLUG_MAX) return undefined;
  const slug = GAME_PATH.exec(pathname)?.[1];
  return slug === undefined ? undefined : { view: 'game', slug };
}

function parseUrl(address: string, base?: string): URL | undefined {
  try {
    return new URL(address, base);
  } catch {
    return undefined;
  }
}

/** Where a link leads, when that is one of this page's views on this site. */
export function routeOfLink(href: string, base: string): { route: Route; url: URL } | undefined {
  const here = parseUrl(base);
  const url = parseUrl(href, base);
  // "null" is the origin of an address that has none (mailto:, data:): two of those are not one site.
  if (!here || !url || here.origin === 'null' || url.origin !== here.origin) return undefined;
  const route = parseRoute(url.pathname);
  return route ? { route, url } : undefined;
}

/** Whether two routes are the same view (for a game's page: the same game). */
export function sameRoute(a: Route, b: Route): boolean {
  if (a.view === 'game' && b.view === 'game') return a.slug === b.slug;
  return a.view === b.view;
}

/** The tab's title: "Tiny Tanks · Game night history"; for History, "Game night history · session history". */
export function pageTitle(site: string, page?: string): string {
  if (page !== undefined) return site ? `${page} · ${site}` : page;
  return site ? `${site} · session history` : 'Session history';
}

/** A click, as the plain values the decision needs (router.ts reads them off the event). */
export interface ClickFacts {
  button: number;
  meta: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  prevented: boolean;
  /** Which click of a quick series this is (MouseEvent.detail): 1 for a single click, 2 for the second of a double click; 0 from the keyboard. */
  detail: number;
}

/** The link under it: its resolved address (HTMLAnchorElement.href), its `target` ('' when none), whether it has a `download` attribute. */
export interface LinkFacts {
  href: string;
  target: string;
  download: boolean;
}

/** What the router does with a click on a link. */
export type LinkAction =
  /** Not the router's: the browser does what it always does. */
  | { kind: 'leave' }
  /** One of the page's links, but a later click of a double click: nothing happens, and the browser loads nothing either. */
  | { kind: 'ignore' }
  /** The address already on screen: scroll to the top, load nothing. */
  | { kind: 'top' }
  /** Show that view in the page. */
  | { kind: 'go'; route: Route; url: URL };

const LEAVE: LinkAction = { kind: 'leave' };

/**
 * Decides what a click on a link does. `current` is the address on screen (location.href).
 * The order matters: what makes a click the browser's own is asked first, where the link leads after.
 */
export function linkAction(click: ClickFacts, link: LinkFacts, current: string): LinkAction {
  // Anything but a plain left click is the browser's: a new tab, a new window, a download, a menu.
  if (click.prevented || click.button !== 0 || click.meta || click.ctrl || click.shift || click.alt) return LEAVE;
  const target = link.target.toLowerCase();
  // An <a> without an address is no link: its `href` reads as "", which would resolve to the address on screen.
  if (link.download || link.href === '' || (target !== '' && target !== '_self')) return LEAVE;

  // Another site, mailto:, a download's path, the data's address, text that is no address.
  const found = routeOfLink(link.href, current);
  const here = parseUrl(current);
  if (!found || !here) return LEAVE;

  const sameView = found.url.pathname === here.pathname && found.url.search === here.search;
  // A jump inside the view on screen is the browser's business.
  if (sameView && found.url.hash) return LEAVE;
  // A later click of a double click. The first one has already put another view under the pointer,
  // and whatever link lies there now is not one the visitor aimed at: a double click follows one link,
  // as it does where every link loads a page.
  if (click.detail > 1) return { kind: 'ignore' };
  if (sameView && !here.hash) return { kind: 'top' };
  // Another address: also the same path with another query (the Games tab on a filtered list shows the
  // whole list), and the address on screen without the #fragment it has there (the History tab at
  // "/#sessions": left to the browser, that would load the page anew).
  return { kind: 'go', route: found.route, url: found.url };
}
