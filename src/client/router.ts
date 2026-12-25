// Shows the view the address names, and keeps showing the right one as the visitor follows the
// page's own links and goes back and forward: no page is loaded in between, and the scroll offset,
// the focus and the tab's title are looked after as a page load would look after them.
//
// Every link the views make is a real <a href>, so the site works the same without this module,
// with a full page load per link. A full page load is also what happens whenever something here
// cannot be done (location.reload, location.assign).
//
// Which clicks are taken over, and what is done with them, is decided by linkAction (route.ts),
// which is pure and tested. This module reads the event and the address, and acts.

import { linkAction, parseRoute, sameRoute } from './route.ts';
import type { Route } from './route.ts';
import { hideTip } from './tooltip.ts';

/** One of the page's views, built for a route. */
export interface View {
  /** What goes into <main>. */
  el: HTMLElement;
  /** The tab's title. */
  title: string;
  /** What takes focus when the view is reached by a link in the page: its heading. Without one, <main> does. */
  heading?: HTMLElement;
  /** Called when the view is in the page (every time it is shown). */
  shown?(): void;
  /** Called before the view is taken out: stop timers, hide what it showed outside `el`. */
  leave?(): void;
}

export interface RouterOptions {
  app: HTMLElement;
  /** The view of a route. May throw. */
  view(route: Route): View;
  /** Told after every change of view. */
  onChange(route: Route): void;
}

/** The links a visitor can leave a view by, and come back to: the tabs' and the view's own. */
const LINKS = '#tabs a, #app a';

/** The view of the address on screen, also for main.ts while there is no view yet. The server serves the page at its three kinds of address only, so the fallback is never used in practice. */
export function routeOfAddress(): Route {
  return parseRoute(location.pathname) ?? { view: 'history' };
}

/** Goes to the section the address names ("#most-played"), now that it exists. */
function scrollToHash(): void {
  let id = '';
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }
  if (id) document.getElementById(id)?.scrollIntoView();
}

/** What scrolls: the window, or the page's own frame on a visit with ?theme= (theme.ts). */
function scroller(): Element | null {
  return document.documentElement.classList.contains('framed') ? document.getElementById('page') : document.scrollingElement;
}

function scrollOffset(): number {
  return scroller()?.scrollTop ?? 0;
}

/** What scrolls sideways inside a view: the wide tables, the list's style chips on a phone, the similar games. */
const SIDEWAYS = '.scroll-x, .gl-styles, .gp-posters';

/** Where the visitor was in an entry's view: how far down, and how far along each of its SIDEWAYS, in document order. */
interface Place {
  top: number;
  sideways: number[];
}

/** Never smoothly: the view has just changed under the visitor. */
function scrollTo(offset: number): void {
  const el = scroller();
  if (el) el.scrollTop = offset;
}

/** Where an entry without a remembered offset starts: at the section its #fragment names, else at the top. */
function scrollToAddress(): void {
  scrollTo(0);
  scrollToHash();
}

/** Whether the scroll offset of the entry on screen is the router's to put back: so from the first followed link on (navigate). */
function restoresScroll(): boolean {
  try {
    return history.scrollRestoration === 'manual';
  } catch {
    return false;
  }
}

/** The number the history entry on screen was stamped with; undefined for an entry the router never saw. */
function stampOf(): number | undefined {
  const state: unknown = history.state;
  if (typeof state !== 'object' || state === null) return undefined;
  const eg = (state as { eg?: unknown }).eg;
  return typeof eg === 'number' && Number.isInteger(eg) ? eg : undefined;
}

function stamp(n: number): void {
  try {
    history.replaceState({ eg: n }, '');
  } catch {
    // An entry without a stamp is taken for a #fragment entry of the view on screen (popstate, below).
  }
}

/** The links among LINKS whose `href` is written exactly so, in document order. Compared in script: no selector is built from an address. */
function linksTo(href: string): HTMLAnchorElement[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>(LINKS)).filter((link) => link.getAttribute('href') === href);
}

/** Whether any of the element's height is in the window. */
function inWindow(el: Element): boolean {
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

/** Shows the view the address names, and keeps showing the right one as the visitor follows links and goes back. */
export function startRouter(options: RouterOptions): void {
  const { app } = options;
  /** The view on screen, and the route it was built for. */
  let view: View | undefined;
  let current = routeOfAddress();

  // Every entry of this page in the tab's history carries { eg: n } in history.state: a counter that
  // says which entry it is. The address is never compared to tell entries apart: the views rewrite
  // their own query (history.replaceState(history.state, '', url), which keeps the stamp), and inside
  // popstate `location` is already the new entry's.
  let n = 0;
  // Two memories under that counter, kept in memory only: the place the visitor left an entry at, and
  // the link they last left it by.
  const places = new Map<number, Place>();
  const followed = new Map<number, { href: string; index: number }>();
  // The dialogs the latest change of view closed, and which change that was (settle, below).
  let closed: HTMLDialogElement[] = [];
  let turn = 0;

  function placeOnScreen(): Place {
    return { top: scrollOffset(), sideways: Array.from(app.querySelectorAll(SIDEWAYS), (row) => row.scrollLeft) };
  }

  /** The view on screen may be a new one of the same address, or the kept one: out of the page, either loses its rows' offsets. */
  function returnTo(place: Place): void {
    scrollTo(place.top);
    app.querySelectorAll(SIDEWAYS).forEach((row, index) => {
      row.scrollLeft = place.sideways[index] ?? 0;
    });
  }

  /** Puts a route's view on screen. The first view, a followed link and Back / Forward all come through here. */
  function show(route: Route): View {
    view?.leave?.();
    hideTip();
    // A modal must not survive a change of view.
    closed = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'));
    for (const dialog of closed) dialog.close();
    turn += 1;
    const next = options.view(route);
    view = next;
    current = route;
    app.replaceChildren(next.el);
    document.title = next.title;
    options.onChange(route);
    next.shown?.();
    return next;
  }

  /**
   * The same for a navigation inside the page. A view that throws there has nobody to report to, so the
   * page is loaded anew: the address is already the new one, and the visitor gets a normal page load of it.
   */
  function showInPage(route: Route): View | undefined {
    try {
      return show(route);
    } catch (err) {
      console.error('History page: showing a view failed', err);
      location.reload();
      return undefined;
    }
  }

  /**
   * With the new tab title, this is what tells a screen-reader user that the page changed; Tab goes on
   * from the top of the view. A view without a heading of its own gives the focus to <main>.
   */
  function focusView(shown: View): void {
    if (shown.heading) {
      shown.heading.focus({ preventScroll: true });
      return;
    }
    // <main> can take the focus only for as long as it holds it (letGo).
    app.setAttribute('tabindex', '-1');
    app.focus({ preventScroll: true });
  }

  /**
   * <main> stops being focusable as soon as the focus leaves it for another place in the page, or a
   * pointer goes down inside it. Left focusable, it would take the focus at every click on plain text
   * in a view, and the next Tab would start from the top of the view (and jump the page there) instead
   * of from the place clicked.
   */
  function letGo(): void {
    app.removeAttribute('tabindex');
  }

  function onBlur(): void {
    // When the whole window loses the focus, <main> is told so too, and stays the page's focused
    // element: it keeps the focus for the visitor's return.
    if (document.activeElement !== app) letGo();
  }

  /**
   * Puts the scroll offset and the focus where a change of view wants them: now, and once more after
   * every dialog that change closed has said so. A dialog's `close` event comes a moment after it is
   * closed, and its owner then hands the focus back to the button that opened it (modal.ts), which
   * scrolls the page to that button as well. That is right when the visitor closes a modal, and wrong
   * when a change of view did and the button is in the page again (Back from one History entry to another).
   */
  function settle(put: () => void): void {
    put();
    const mine = turn;
    for (const dialog of closed) {
      // Added after the owner's listener, so it runs after it; and not at all once another change of view has come.
      dialog.addEventListener(
        'close',
        () => {
          if (turn === mine) put();
        },
        { once: true },
      );
    }
  }

  /** A link was followed: a new history entry, the view at its top, focus on its heading. */
  function navigate(route: Route, url: URL, link: HTMLAnchorElement): void {
    // The entry being left may be one the browser made for a #fragment (a hand-edited hash): it belongs to this view.
    if (stampOf() === undefined) stamp(n);
    places.set(n, placeOnScreen());
    // A game can be linked twice on one page: remember which of the links to that address it was.
    const href = link.getAttribute('href') ?? '';
    followed.set(n, { href, index: linksTo(href).indexOf(link) });
    try {
      // From here on the router puts the scroll offset back itself (Back and Forward, below).
      history.scrollRestoration = 'manual';
    } catch {
      // The browser's own restoring is then merely overruled.
    }
    try {
      history.pushState({ eg: n + 1 }, '', url);
    } catch {
      location.assign(url.href);
      return;
    }
    n += 1;
    // The push cut off whatever entry had that number before.
    places.delete(n);
    followed.delete(n);

    const shown = showInPage(route);
    if (!shown) return;
    settle(() => {
      scrollTo(0);
      if (url.hash) scrollToHash();
      focusView(shown);
    });
  }

  function onClick(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    const action = linkAction(
      {
        button: event.button,
        meta: event.metaKey,
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        prevented: event.defaultPrevented,
        detail: event.detail,
      },
      { href: link.href, target: link.target, download: link.hasAttribute('download') },
      location.href,
    );
    // Not ours: a new tab, a download, another site, a jump inside the view. The browser does what it always does.
    if (action.kind === 'leave') return;
    event.preventDefault();
    if (action.kind === 'go') navigate(action.route, action.url, link);
    else if (action.kind === 'top') scrollTo(0);
    // Otherwise a later click of a double click: nothing at all, and the browser loads nothing either.
  }

  /** Back or Forward: the view of that entry, where the visitor left it. */
  function onPopState(): void {
    const m = stampOf();
    if (m === undefined && !sameRoute(routeOfAddress(), current)) {
      // An entry without a stamp that names another view is not one the router knows: a plain page load of its address.
      location.reload();
      return;
    }
    if (m === undefined || m === n) {
      // A move between the view's own entry and one of its #fragment entries. An entry the browser made
      // by itself for a #fragment has no stamp yet: it gets the view's own number.
      if (m === undefined) stamp(n);
      // The browser puts the scroll offset of such an entry back itself, until the router has taken
      // that over (navigate). From then on nobody else moves the page: it goes where the address says.
      if (restoresScroll()) scrollToAddress();
      return;
    }

    places.set(n, placeOnScreen());
    // The link that entry was last left by stays remembered: it is still the best guess of where in it the visitor was.
    n = m;
    const shown = showInPage(routeOfAddress());
    if (!shown) return;
    settle(() => {
      // After a reload the memories are empty: the place the address names, and the heading.
      const place = places.get(m);
      if (place) returnTo(place);
      else scrollToAddress();
      // Focus goes back to where it was as nearly as can be told: the link the visitor last left this entry by.
      // On the heading (off screen, at the top) the next Tab would jump the page away from where they are.
      const left = followed.get(m);
      const same = left ? linksTo(left.href) : [];
      const link = (left ? same[left.index] : undefined) ?? same[0];
      // Unless they have scrolled away from that link since: then the next Tab would jump back to it.
      if (link && inWindow(link)) link.focus({ preventScroll: true });
      if (!link || document.activeElement !== link) focusView(shown);
    });
  }

  // The first view is shown without moving focus, as a page load leaves it. If it throws, nothing of
  // the router is left behind: main.ts shows the error, and "Try again" can start over.
  show(current);
  scrollToHash();

  // A reload, or Back into the site from elsewhere, finds the entry's number in its state.
  n = stampOf() ?? 0;
  stamp(n);
  document.addEventListener('click', onClick);
  window.addEventListener('popstate', onPopState);
  app.addEventListener('blur', onBlur);
  app.addEventListener('pointerdown', letGo);
}
