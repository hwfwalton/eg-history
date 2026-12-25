// A game's page, at "/games/<slug>".
//
// A stub for now: the view holds its heading and nothing else, so the page's shell, tabs and router
// can be built and checked before the page is.

import type { HistoryData } from '../types.ts';
import { h } from './dom.ts';
import { pageTitle } from './route.ts';
import type { View } from './router.ts';

/** A game's page, or the "no game here" view when the record has no game at that address. */
export function gamePageView(data: HistoryData, slug: string): View {
  const game = data.games.find((candidate) => candidate.slug === slug);
  if (!game) {
    // The address is well-formed but no game has that slug. The server answered 404 with the page as
    // its body, and the script cannot see the status: the data says there is no such game.
    const heading = h('h2', { id: 'gp-missing-title', attrs: { tabindex: -1 } }, 'No game at this address');
    return {
      el: h('section', { class: 'gp-missing', attrs: { 'aria-labelledby': 'gp-missing-title' } }, heading),
      title: pageTitle(data.title, 'Game not found'),
      heading,
    };
  }
  // The router's focus target when the view is reached by a link in the page.
  const heading = h('h2', { id: 'gp-name', class: 'gp-name', attrs: { tabindex: -1 } }, game.name);
  return {
    el: h('article', { class: 'gp', attrs: { 'aria-labelledby': 'gp-name' } }, heading),
    title: pageTitle(data.title, game.name),
    heading,
  };
}
