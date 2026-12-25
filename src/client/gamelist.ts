// The games list, at "/games": every game the record has.
//
// A stub for now: the view holds its heading and nothing else, so the page's shell, tabs and router
// can be built and checked before the list is.

import type { HistoryData } from '../types.ts';
import { h } from './dom.ts';
import { pageTitle } from './route.ts';
import type { View } from './router.ts';

/** The games list: every game the record has, as cards, tiles or compact rows. */
export function gameListView(data: HistoryData): View {
  // The router's focus target when the view is reached by a link in the page.
  const heading = h('h2', { id: 'gl-title', attrs: { tabindex: -1 } }, "Every game we've played");
  return {
    el: h('section', { class: 'gl', attrs: { 'aria-labelledby': 'gl-title' } }, heading),
    title: pageTitle(data.title, 'Games'),
    heading,
  };
}
