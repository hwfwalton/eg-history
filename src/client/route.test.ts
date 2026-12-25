import { describe, expect, it } from 'vitest';
// A test file is never served, so it may import the server's rule to check the page's copy against it.
import { slugFromPath, SLUG_MAX as SERVER_SLUG_MAX, GAMES_PATH as SERVER_GAMES_PATH } from '../slug.ts';
import { GAMES_PATH, HISTORY_PATH, SLUG_MAX, gamePath, linkAction, pageTitle, parseRoute, routeOfLink, sameRoute } from './route.ts';
import type { ClickFacts, LinkFacts } from './route.ts';

// Every name and address below is made up.
const SITE = 'http://site.test';
const A80 = 'a'.repeat(SLUG_MAX);
const A81 = 'a'.repeat(SLUG_MAX + 1);
/** The slug the page reads from a path, as the server's slugFromPath gives it: undefined unless it is a game's address. */
const pageSlug = (path: string): string | undefined => {
  const route = parseRoute(path);
  return route?.view === 'game' ? route.slug : undefined;
};

describe('parseRoute', () => {
  it('knows the three kinds of address', () => {
    expect(parseRoute('/')).toEqual({ view: 'history' });
    expect(parseRoute('/games')).toEqual({ view: 'games' });
    expect(parseRoute('/games/among-them')).toEqual({ view: 'game', slug: 'among-them' });
    expect(parseRoute('/games/404-daybreak')).toEqual({ view: 'game', slug: '404-daybreak' });
    expect(parseRoute(`/games/${A80}`)).toEqual({ view: 'game', slug: A80 });
  });

  it.each([
    '/games/',
    '/games/A',
    '/games/a/b',
    '/games/a--b',
    '/games/-a',
    '/games/a-',
    '/games/among-them/',
    '/games/among%2Dthem',
    '/games/%61',
    '/games/a~b',
    '/games/a+b',
    '/games/a%b',
    '/games/a:b',
    '/games/among-them\n',
    '/Games',
    '/Games/among-them',
    '/GAMES/a',
    '/games.csv',
    '/sessions.csv',
    '/api/history.json',
    '//games',
    '/index.html',
    '',
    `/games/${A81}`,
    `/games/${'a'.repeat(100_000)}`,
  ])('%j names no view', (path) => {
    expect(parseRoute(path)).toBeUndefined();
  });

  it('agrees with the server about what a game address is', () => {
    expect(GAMES_PATH).toBe(SERVER_GAMES_PATH);
    expect(SLUG_MAX).toBe(SERVER_SLUG_MAX);
    const paths = [
      '/games/among-them',
      '/games/a',
      '/games/0',
      '/games/sins-of-an-empire-trilogy',
      `/games/${A80}`,
      `/games/${A81}`,
      `/games/${'ab-'.repeat(26)}ab`,
      `/games/${'ab-'.repeat(27)}ab`,
      '/games/',
      '/games',
      '/games/A',
      '/games/a/b',
      '/games/a--b',
      '/games/-a',
      '/games/a-',
      '/games/a_b',
      '/games/a.b',
      '/games/a b',
      '/games/among-them/',
      '/games/among-them?x',
      '/games/among-them#x',
      '/games/é',
      '/games/among-them\n',
      '/games/among%2Dthem',
      '/games/%61',
      '/Games/among-them',
      '/GAMES/a',
      '/games/constructor',
      '/games/__proto__',
      '/gamesamong-them',
      '//games/among-them',
      '/',
      '',
    ];
    for (const path of paths) expect(pageSlug(path), JSON.stringify(path)).toBe(slugFromPath(path));
  });

  it('agrees with the server whatever character turns up, and wherever', () => {
    // Every ASCII character, and a few from beyond: an accented letter in both cases, a full-width
    // letter, a line separator, a no-break space, a combining accent, a character of two code units.
    const chars = [...Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)), 'é', 'É', '\uff41', '\u2028', '\u00a0', '\u0301', '\u{1f3b2}'];
    const prefix = '/games/';
    const paths: string[] = [];
    for (const char of chars) {
      // Alone, and at the start, in the middle and at the end of a slug.
      paths.push(`${prefix}${char}`, `${prefix}${char}b`, `${prefix}a${char}b`, `${prefix}a${char}`);
      for (let at = 0; at <= prefix.length; at += 1) {
        // Put into the prefix, and in place of one of its characters.
        paths.push(`${prefix.slice(0, at)}${char}${prefix.slice(at)}ab`);
        if (at < prefix.length) paths.push(`${prefix.slice(0, at)}${char}${prefix.slice(at + 1)}ab`);
      }
    }
    let games = 0;
    for (const path of paths) {
      const slug = pageSlug(path);
      expect(slug, JSON.stringify(path)).toBe(slugFromPath(path));
      if (slug !== undefined) games += 1;
    }
    // The list is not all refusals: letters and digits make addresses in every place of a slug, a hyphen only in the middle.
    expect(pageSlug('/games/a-b')).toBe('a-b');
    expect(pageSlug('/games/-b')).toBeUndefined();
    expect(games).toBeGreaterThan(36 * 4);
    expect(games).toBeLessThan(paths.length / 10);
  });
});

describe('gamePath', () => {
  it('is the address parseRoute reads back', () => {
    expect(gamePath('among-them')).toBe('/games/among-them');
    expect(parseRoute(gamePath('pokemon-unite'))).toEqual({ view: 'game', slug: 'pokemon-unite' });
    expect(HISTORY_PATH).toBe('/');
  });
});

describe('routeOfLink', () => {
  const base = `${SITE}/games?q=wizard`;

  it('follows a relative link, keeping its query and fragment', () => {
    const found = routeOfLink('/games/among-them?x=1#tl-title', base);
    expect(found?.route).toEqual({ view: 'game', slug: 'among-them' });
    expect(found?.url.href).toBe(`${SITE}/games/among-them?x=1#tl-title`);
    expect(routeOfLink('/', base)?.route).toEqual({ view: 'history' });
    // Relative to the address on screen, as the browser resolves it.
    expect(routeOfLink('games/among-them', `${SITE}/`)?.url.pathname).toBe('/games/among-them');
  });

  it('follows an absolute link to the same site', () => {
    const found = routeOfLink(`${SITE}/games?sort=name#gl-title`, base);
    expect(found?.route).toEqual({ view: 'games' });
    expect(found?.url.search).toBe('?sort=name');
    expect(found?.url.hash).toBe('#gl-title');
  });

  it.each([
    ['another site', 'https://store.steampowered.com/app/1/'],
    ['the same host over https', 'https://site.test/games'],
    ['the same host on another port', 'http://site.test:8080/games'],
    ['a look-alike host', 'http://site.test.example/games'],
    ['an address with no site in it', 'mailto:x@site.test'],
    ['a script address', 'javascript:void(0)'],
    ["a download's path", '/sessions.csv'],
    ['the other download', '/games.csv'],
    ["the data's address", '/api/history.json'],
    ['one slash too many', '/games/'],
    ['a path that is no slug', '/games/A'],
    ['text that is not an address', 'http://['],
  ])('leaves %s alone', (_what, href) => {
    expect(routeOfLink(href, base)).toBeUndefined();
  });

  it('gives up when the address on screen cannot be read', () => {
    expect(routeOfLink('/games', 'not an address')).toBeUndefined();
    expect(routeOfLink(`${SITE}/games`, '')).toBeUndefined();
  });

  it('never takes two addresses without a site for the same site', () => {
    expect(routeOfLink('/games', 'data:text/html,x')).toBeUndefined();
    expect(routeOfLink('file:///games', 'file:///index.html')).toBeUndefined();
  });
});

describe('sameRoute', () => {
  it('compares the view, and for a game its slug', () => {
    expect(sameRoute({ view: 'history' }, { view: 'history' })).toBe(true);
    expect(sameRoute({ view: 'games' }, { view: 'games' })).toBe(true);
    expect(sameRoute({ view: 'history' }, { view: 'games' })).toBe(false);
    expect(sameRoute({ view: 'game', slug: 'among-them' }, { view: 'game', slug: 'among-them' })).toBe(true);
    expect(sameRoute({ view: 'game', slug: 'among-them' }, { view: 'game', slug: 'tiny-tanks' })).toBe(false);
    expect(sameRoute({ view: 'game', slug: 'among-them' }, { view: 'games' })).toBe(false);
    expect(sameRoute({ view: 'games' }, { view: 'game', slug: 'among-them' })).toBe(false);
  });
});

describe('pageTitle', () => {
  it('has four forms', () => {
    expect(pageTitle('Board Game Club')).toBe('Board Game Club · session history');
    expect(pageTitle('')).toBe('Session history');
    expect(pageTitle('Board Game Club', 'Games')).toBe('Games · Board Game Club');
    expect(pageTitle('', 'Tiny Tanks')).toBe('Tiny Tanks');
  });
});

describe('linkAction', () => {
  const CURRENT = `${SITE}/games?q=wizard`;
  /** A plain left click on a link with no target and no download: the starting point of every case. */
  const CLICK: ClickFacts = { button: 0, meta: false, ctrl: false, shift: false, alt: false, prevented: false, detail: 1 };
  const link = (href: string, extra: Partial<LinkFacts> = {}): LinkFacts => ({ href, target: '', download: false, ...extra });

  it.each([
    ['History', link(`${SITE}/`), { view: 'history' }, `${SITE}/`],
    ['a game', link(`${SITE}/games/among-them`), { view: 'game', slug: 'among-them' }, `${SITE}/games/among-them`],
    ['an address not yet resolved', link('/games/among-them'), { view: 'game', slug: 'among-them' }, `${SITE}/games/among-them`],
    ['the same path with no query (the Games tab on a filtered list)', link(`${SITE}/games`), { view: 'games' }, `${SITE}/games`],
    ['the same path with a longer query', link(`${SITE}/games?q=wizard&sort=name`), { view: 'games' }, `${SITE}/games?q=wizard&sort=name`],
    ['another view with a fragment', link(`${SITE}/#sessions`), { view: 'history' }, `${SITE}/#sessions`],
    ['a link with target="_self"', link(`${SITE}/`, { target: '_self' }), { view: 'history' }, `${SITE}/`],
    ['a link with target="_SELF"', link(`${SITE}/`, { target: '_SELF' }), { view: 'history' }, `${SITE}/`],
  ] as const)('shows the view in the page for %s', (_what, facts, route, address) => {
    const action = linkAction(CLICK, facts, CURRENT);
    expect(action.kind).toBe('go');
    if (action.kind !== 'go') return;
    expect(action.route).toEqual(route);
    expect(action.url.href).toBe(address);
  });

  it('only scrolls to the top for the address already on screen', () => {
    expect(linkAction(CLICK, link(`${SITE}/games?q=wizard`), CURRENT)).toEqual({ kind: 'top' });
    expect(linkAction(CLICK, link(`${SITE}/`), `${SITE}/`)).toEqual({ kind: 'top' });
    expect(linkAction(CLICK, link(`${SITE}/games/among-them`), `${SITE}/games/among-them`)).toEqual({ kind: 'top' });
    // An empty fragment is none.
    expect(linkAction(CLICK, link(`${SITE}/`), `${SITE}/#`)).toEqual({ kind: 'top' });
  });

  it.each([
    ['History', `${SITE}/`, `${SITE}/#sessions`, { view: 'history' }],
    ['a filtered list', `${SITE}/games?q=wizard`, `${SITE}/games?q=wizard#gl-title`, { view: 'games' }],
    ['a game', `${SITE}/games/among-them`, `${SITE}/games/among-them#tl-title`, { view: 'game', slug: 'among-them' }],
  ] as const)('shows %s at its own address when the one on screen has a fragment the link has not', (_what, href, current, route) => {
    // "Scroll to the top" would leave the fragment in the address, and the browser's own handling
    // would load the page anew: the link's address is another one, and is followed in the page.
    const action = linkAction(CLICK, link(href), current);
    expect(action.kind).toBe('go');
    if (action.kind !== 'go') return;
    expect(action.route).toEqual(route);
    expect(action.url.href).toBe(href);
  });

  it.each([
    ['another view', `${SITE}/games/among-them`],
    ['the same view under another query', `${SITE}/games`],
    ['the address on screen', `${SITE}/games?q=wizard`],
  ])('does nothing for the later clicks of a double click on a link to %s', (_what, href) => {
    // The first click has already put another view under the pointer: what lies there now was not aimed at.
    expect(linkAction({ ...CLICK, detail: 2 }, link(href), CURRENT)).toEqual({ kind: 'ignore' });
    expect(linkAction({ ...CLICK, detail: 3 }, link(href), CURRENT)).toEqual({ kind: 'ignore' });
  });

  it('follows a link opened from the keyboard or by script, which count no clicks', () => {
    expect(linkAction({ ...CLICK, detail: 0 }, link(`${SITE}/games/among-them`), CURRENT).kind).toBe('go');
    expect(linkAction({ ...CLICK, detail: 0 }, link(`${SITE}/games?q=wizard`), CURRENT)).toEqual({ kind: 'top' });
  });

  it.each([
    ['the Cmd key', link(`${SITE}/games/among-them`), { meta: true }],
    ['the middle button', link(`${SITE}/games/among-them`), { button: 1 }],
    ['a click something else already handled', link(`${SITE}/games/among-them`), { prevented: true }],
    ['a link that opens a new tab', link(`${SITE}/games/among-them`, { target: '_blank' }), {}],
    ['a download', link(`${SITE}/games/among-them`, { download: true }), {}],
    ['another site', link('https://store.steampowered.com/app/1/'), {}],
    ["a download's path", link(`${SITE}/sessions.csv`), {}],
    ['a jump inside the view on screen', link(`${SITE}/games?q=wizard#gl-title`), {}],
  ] as const)('leaves a double click with %s to the browser all the same', (_what, facts, extra) => {
    expect(linkAction({ ...CLICK, ...extra, detail: 2 }, facts, CURRENT)).toEqual({ kind: 'leave' });
  });

  it.each([
    ['the Cmd key', { meta: true }],
    ['the Ctrl key', { ctrl: true }],
    ['the Shift key', { shift: true }],
    ['the Alt key', { alt: true }],
    ['the middle button', { button: 1 }],
    ['the right button', { button: 2 }],
    ['a click something else already handled', { prevented: true }],
  ] as const)('leaves a click with %s to the browser', (_what, extra) => {
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/games/among-them`), CURRENT)).toEqual({ kind: 'leave' });
  });

  // The rules come in this order: what makes a click the browser's is asked before where the link
  // leads. So the tab of the view on screen still opens in a new tab with Cmd, and a download whose
  // address is the one on screen is still a download.
  it.each([
    ['the Cmd key', {}, { meta: true }],
    ['the Ctrl key', {}, { ctrl: true }],
    ['the Shift key', {}, { shift: true }],
    ['the Alt key', {}, { alt: true }],
    ['the middle button', {}, { button: 1 }],
    ['the right button', {}, { button: 2 }],
    ['a click something else already handled', {}, { prevented: true }],
    ['target="_blank"', { target: '_blank' }, {}],
    ['another target', { target: 'other' }, {}],
    ['a download', { download: true }, {}],
  ] as const)('leaves a click on a link to the address on screen to the browser too, with %s', (_what, facts, extra) => {
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/games?q=wizard`, facts), CURRENT)).toEqual({ kind: 'leave' });
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/`, facts), `${SITE}/`)).toEqual({ kind: 'leave' });
    // And when that address has a fragment, in the link or on screen.
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/games?q=wizard#gl-title`, facts), CURRENT)).toEqual({ kind: 'leave' });
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/`, facts), `${SITE}/#sessions`)).toEqual({ kind: 'leave' });
    // A fragment in the link changes nothing about that, wherever it leads.
    expect(linkAction({ ...CLICK, ...extra }, link(`${SITE}/#sessions`, facts), CURRENT)).toEqual({ kind: 'leave' });
  });

  it.each([
    ['target="_blank"', link(`${SITE}/games/among-them`, { target: '_blank' })],
    ['another target', link(`${SITE}/games/among-them`, { target: 'other' })],
    ['a download', link(`${SITE}/games/among-them`, { download: true })],
    ['another site', link('https://store.steampowered.com/app/1/')],
    ['a mail address', link('mailto:x@site.test')],
    ["a download's path", link(`${SITE}/sessions.csv`)],
    ["the data's address", link(`${SITE}/api/history.json`)],
    ['one slash too many', link(`${SITE}/games/`)],
    ['a path that is no slug', link(`${SITE}/games/A`)],
    ['the address on screen with a fragment', link(`${SITE}/games?q=wizard#gl-title`)],
    ['an address that cannot be read', link('http://[')],
    ['an <a> without an address', link('')],
  ] as const)('leaves a link with %s to the browser', (_what, facts) => {
    expect(linkAction(CLICK, facts, CURRENT)).toEqual({ kind: 'leave' });
  });

  it('leaves everything to the browser when the address on screen cannot be read', () => {
    expect(linkAction(CLICK, link('/games'), 'not an address')).toEqual({ kind: 'leave' });
    expect(linkAction(CLICK, link(`${SITE}/games`), '')).toEqual({ kind: 'leave' });
  });
});
