// What the two Games views share: a game's picture as an <img>, the block that stands in for a
// picture a game doesn't have, a line of small print that wraps between its parts, and the link to
// a game's page. The History view uses two of them as well: the picture ("Last session") and the
// link (its tables).
//
// All art comes from GameView.steam: addresses the server built on Steam's image server from file
// names it validated (../art.ts). The page does not check them again; the server's validation and
// the Content-Security-Policy's img-src are the guards. Steam may have no picture for a game, and a
// picture may fail to load in the visitor's browser: either way the game gets a stand-in of the
// same box, so nothing moves.

import type { GameArt, GameView } from '../types.ts';
import { initials, tintSlot } from './data.ts';
import { h } from './dom.ts';
import type { Child, Props } from './dom.ts';
import { gamePath } from './route.ts';

/** Which of a game's pictures: the 460×215 banner with its logo, the 2:3 box art, or the wide picture without a logo. */
export type ArtShape = 'banner' | 'portrait' | 'hero';

/** The files' own sizes. They reserve the picture's box before it loads; the stylesheet sets the size shown. */
const SIZES: Record<ArtShape, { width: number; height: number }> = {
  banner: { width: 460, height: 215 },
  portrait: { width: 300, height: 450 },
  hero: { width: 1920, height: 620 },
};

export interface ArtOptions {
  /** Classes for the <img>. */
  class?: string;
  /** Load only when it comes near the screen: for lists. */
  lazy?: boolean;
  /** Offer the double-size file to sharp screens, when there is one. */
  sharp?: boolean;
  /** What replaces the image if it can't be loaded. Without it the image is just removed. */
  fallback?: () => Node;
}

/**
 * One of a game's pictures. Decorative: the game's name is always printed beside it. Put it into its
 * parent in the task that made it: a picture that fails while it has none cannot be replaced by its fallback.
 */
export function artImage(art: GameArt, shape: ArtShape, options: ArtOptions = {}): HTMLImageElement {
  const { width, height } = SIZES[shape];
  const img = h('img', {
    class: options.class,
    attrs: {
      alt: '',
      width,
      height,
      decoding: 'async',
      // Before `src`, so the browser knows to wait before it knows what to fetch.
      loading: options.lazy ? 'lazy' : undefined,
      referrerpolicy: 'no-referrer',
      srcset: options.sharp && art.src2x ? `${art.src} 1x, ${art.src2x} 2x` : undefined,
      src: art.src,
    },
  });
  const { fallback } = options;
  img.addEventListener('error', () => (fallback ? img.replaceWith(fallback()) : img.remove()), { once: true });
  return img;
}

/**
 * The block that stands in for missing art: the game's initials on its tint, with a small label above
 * when given. Its size and shape come from the caller's class, the one the picture would carry.
 */
export function standIn(name: string, cls: string, label?: string): HTMLElement {
  return h(
    'span',
    { class: `ga-stand tint${tintSlot(name)} ${cls}`, attrs: { 'aria-hidden': 'true' } },
    label ? h('span', { class: 'ga-stand-label' }, label) : null,
    h('span', { class: 'ga-stand-initials' }, initials(name)),
  );
}

/**
 * The parts of a line with a "·" between them. The line breaks between two parts, never inside one
 * that fits, and a part that starts a new line shows no "·" in front of it (styles.css: .ga-dotted).
 * The text keeps every "·" and space, for whoever reads or copies it.
 */
export function dottedLine(tag: 'p' | 'span', cls: string, parts: readonly string[]): HTMLElement {
  const spans = parts.flatMap((part, index) => (index === 0 ? [h('span', null, part)] : [' ', h('span', null, h('span', { class: 'ga-dot' }, '· '), part)]));
  return h(tag, { class: `ga-dotted ${cls}` }, ...spans);
}

/** A link to a game's page. */
export function gameAnchor(game: GameView, props: Props | null, ...children: Child[]): HTMLAnchorElement {
  const link = h('a', props, ...children);
  // The address last and on the element itself, so nothing a caller passes can point the link elsewhere, however it spells "href".
  link.setAttribute('href', gamePath(game.slug));
  return link;
}
