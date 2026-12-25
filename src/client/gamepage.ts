// A game's page, at "/games/<slug>": its art and name, what the record says about it, every session
// it was played in (a dot timeline and a table: gamesessions.ts), its neighbours in most-played
// order and the games like it. Also the "no game here" view, for an address no game has.
//
// The view is built once per visit from the data the page already has; nothing is computed here
// that the server could have (gamefacts.ts puts the figures into words). In the markup the main
// column comes before the side column, so a narrow window and a screen reader meet the sessions
// first; a wide window puts the side column on the left (gamepage.css).

import type { GameView, HistoryData } from '../types.ts';
import { ALL_KEY, gamesByName, pickSlice, safeHref, tintSlot, whereLabel } from './data.ts';
import { h, icon, srOnly } from './dom.ts';
import { artImage, dottedLine, gameAnchor, standIn } from './gameart.ts';
import { findGame, heroKind, linkLabel, neighbourLabel, neighbours, posterSub, rankLine, similarCaption, statTiles } from './gamefacts.ts';
import { sessionCards } from './gamesessions.ts';
import { tile } from './page.ts';
import { GAMES_PATH, pageTitle } from './route.ts';
import type { View } from './router.ts';

/**
 * The band at the top with the game's name: over its wide art, over its banner blurred (with the
 * banner itself beside the name), or on the game's tint when Steam has neither. The three share
 * their markup, so a picture that fails to load only changes the classes.
 */
function hero(game: GameView): { el: HTMLElement; heading: HTMLElement } {
  // The router's focus target when the page is reached by a link.
  const heading = h('h2', { id: 'gp-name', class: 'gp-name', attrs: { tabindex: -1 } }, game.name);
  const text = h('div', { class: 'gp-hero-text' }, heading);
  const kind = heroKind(game);
  const plain = `gp-hero is-plain tint${tintSlot(game.name)}`;
  const el = h('header', { class: kind === 'plain' ? plain : `gp-hero is-${kind}` }, text);

  const pictures: HTMLImageElement[] = [];
  const wide = game.steam?.hero;
  const banner = game.steam?.banner;
  if (kind === 'art' && wide) {
    const picture = artImage(wide, 'hero', { class: 'gp-hero-img' });
    pictures.push(picture);
    el.prepend(picture);
  } else if (kind === 'banner' && banner) {
    const backdrop = artImage(banner, 'banner');
    const inset = artImage(banner, 'banner', { class: 'gp-hero-inset', sharp: true });
    pictures.push(backdrop, inset);
    el.prepend(h('span', { class: 'gp-hero-blur', attrs: { 'aria-hidden': 'true' } }, backdrop));
    text.prepend(inset);
  }
  // A hero picture has no stand-in of its own: when one fails the whole hero becomes the plain band.
  // The heading stays the element it was, so focus is not lost.
  const turnPlain = (): void => {
    for (const picture of pictures) picture.remove();
    el.querySelector('.gp-hero-blur')?.remove();
    el.className = plain;
  };
  for (const picture of pictures) picture.addEventListener('error', turnPlain, { once: true });
  return { el, heading };
}

/** What the game is, in the words of its store page. */
function description(game: GameView): HTMLElement | null {
  const text = game.steam?.description;
  if (!text) return null;
  return h('div', { class: 'gp-about' }, h('p', { class: 'gp-desc' }, text), h('p', { class: 'gp-src' }, 'From its Steam page'));
}

/** The stat tiles. Figures, not charts. */
function stats(data: HistoryData, game: GameView): HTMLElement {
  const all = pickSlice(data.slices, ALL_KEY);
  const totals = { played: all?.played ?? 0, onePlayGames: all?.onePlayGames ?? 0 };
  return h('dl', { class: 'tiles gp-stats' }, ...statTiles(game, totals, data.today).map((stat) => tile(stat.label, stat.value, stat.note, stat.unit)));
}

/** The box art, or its stand-in: the game's style over its initials. */
function boxArt(game: GameView): HTMLElement {
  const standsIn = (): HTMLElement => standIn(game.name, 'gp-box gp-box-stand', game.style);
  const portrait = game.steam?.portrait;
  return portrait ? artImage(portrait, 'portrait', { class: 'gp-box', sharp: true, fallback: standsIn }) : standsIn();
}

/** One row of the facts card; nothing when the game has no value for it. */
function fact(label: string, value: string | number | undefined): HTMLElement | null {
  if (value === undefined || value === '') return null;
  return h('div', { class: 'gp-row' }, h('dt', null, label), h('dd', null, value));
}

/** What the record and Steam say about the game, and the link to where it is played. */
function factsCard(game: GameView): HTMLElement {
  const tags =
    game.tags.length > 0
      ? h(
          'div',
          { class: 'gp-row gp-row-tags' },
          h('dt', null, 'Tags'),
          // A space between the chips, for whoever copies the text: they are laid out as boxes.
          h('dd', { class: 'gp-tags' }, ...game.tags.flatMap((tag, index) => (index === 0 ? [h('span', { class: 'gp-chip' }, tag)] : [' ', h('span', { class: 'gp-chip' }, tag)]))),
        )
      : null;
  const label = linkLabel(game.link);
  const href = safeHref(game.link);
  const link =
    label && href
      ? h('a', { class: 'ghost gp-link', attrs: { href, target: '_blank', rel: 'noopener noreferrer' } }, label, icon('external'), srOnly(' (opens in a new tab)'))
      : null;
  return h(
    'div',
    { class: 'card gp-facts' },
    h(
      'dl',
      null,
      fact('Style', game.style),
      fact('Mode', game.mode),
      fact('Played on', game.where),
      fact('Developer', game.developer),
      fact('Released', game.steam?.released),
      tags,
    ),
    link,
  );
}

/** A link to the game one place up or down, with a thumbnail of its box art. */
function neighbour(which: 'Previous' | 'Next', other: GameView): HTMLElement {
  const standsIn = (): HTMLElement => standIn(other.name, 'gp-thumb is-small');
  const portrait = other.steam?.portrait;
  return gameAnchor(
    other,
    { class: 'gp-sib' },
    portrait ? artImage(portrait, 'portrait', { class: 'gp-thumb', lazy: true, fallback: standsIn }) : standsIn(),
    h('span', { class: 'gp-sib-text' }, h('span', { class: 'gp-sib-label' }, neighbourLabel(which, other)), ' ', h('span', { class: 'gp-sib-name' }, other.name)),
  );
}

/** Where the game stands in most-played order, and the games next to it. */
function otherGames(data: HistoryData, game: GameView): HTMLElement {
  const { previous, next } = neighbours(data.games, game);
  return h(
    'nav',
    { class: 'gp-others', attrs: { 'aria-label': 'Other games' } },
    h('p', { class: 'gp-rank' }, rankLine(game.rank, data.games.length)),
    previous || next ? h('div', { class: 'gp-sibs' }, previous ? neighbour('Previous', previous) : null, next ? neighbour('Next', next) : null) : null,
  );
}

/** A similar game: its box art over its name. */
function poster(other: GameView, today: string): HTMLElement {
  const standsIn = (): HTMLElement => standIn(other.name, 'gp-poster-art gp-poster-stand', whereLabel(other));
  const portrait = other.steam?.portrait;
  return h(
    'li',
    null,
    gameAnchor(
      other,
      { class: 'gp-poster' },
      portrait ? artImage(portrait, 'portrait', { class: 'gp-poster-art', lazy: true, fallback: standsIn }) : standsIn(),
      h('span', { class: 'gp-poster-text' }, h('span', { class: 'gp-poster-name ga-name' }, other.name), ' ', dottedLine('span', 'gp-poster-sub', posterSub(other, today))),
    ),
  );
}

/** "Similar games": a row of posters. Which games, and in what order, is the server's doing. */
function similarRow(game: GameView, games: ReadonlyMap<string, GameView>, today: string): HTMLElement | null {
  const { similar } = game;
  if (!similar) return null;
  const found = similar.games.flatMap((name) => games.get(name) ?? []);
  if (found.length === 0) return null;
  const caption = similarCaption(similar.by);
  return h(
    'section',
    { class: 'gp-similar', attrs: { 'aria-labelledby': 'gp-similar-title' } },
    h('div', { class: 'gp-similar-head' }, h('h3', { id: 'gp-similar-title', class: 'gp-h3' }, 'Similar games'), caption ? h('p', { class: 'gp-cap' }, caption) : null),
    h('ul', { class: 'gp-posters' }, ...found.map((other) => poster(other, today))),
  );
}

/**
 * The view for an address that is well-formed but that no game has. The server answered 404 with
 * the page as its body, and the script cannot see the status: the data says there is no such game.
 */
function notFound(data: HistoryData): View {
  const heading = h('h2', { id: 'gp-missing-title', attrs: { tabindex: -1 } }, 'No game at this address');
  return {
    el: h(
      'section',
      { class: 'gp-missing', attrs: { 'aria-labelledby': 'gp-missing-title' } },
      heading,
      h('p', null, 'The record has no game here. It may have been renamed.'),
      h('p', null, h('a', { attrs: { href: GAMES_PATH } }, 'All games')),
    ),
    title: pageTitle(data.title, 'Game not found'),
    heading,
  };
}

/** A game's page, or the "no game here" view when the record has no game at that address. */
export function gamePageView(data: HistoryData, slug: string): View {
  const game = findGame(data.games, slug);
  if (!game) return notFound(data);

  const games = gamesByName(data.games);
  const { el: band, heading } = hero(game);
  const { timeline, table } = sessionCards(data, game, games);
  const el = h(
    'article',
    { class: 'gp', attrs: { 'aria-labelledby': 'gp-name' } },
    // Always the plain list: the browser's Back returns to the list as the visitor left it.
    h('a', { class: 'gp-back', attrs: { href: GAMES_PATH } }, icon('back'), 'All games'),
    band,
    h(
      'div',
      { class: 'gp-cols' },
      h('div', { class: 'gp-main' }, description(game), stats(data, game), timeline, table),
      h('aside', { class: 'gp-side', attrs: { 'aria-label': 'About the game' } }, boxArt(game), factsCard(game), otherGames(data, game)),
    ),
    similarRow(game, games, data.today),
  );
  return { el, title: pageTitle(data.title, game.name), heading };
}
