// The "last session" card: what was played at the latest session, with the game's box art, and the
// session before it beside it. Only shown with the ranges that reach up to now (data.ts,
// showsLastSession): next to 2023's numbers it would be out of place.
//
// The art comes from Steam (../art.ts) and may be missing, or fail to load in the visitor's browser:
// either way the game gets a stand-in, a tinted tile with its initials.

import type { GameArt, RecentSession } from '../types.ts';
import { card, gameButton } from './card.ts';
import type { Ctx, Section } from './card.ts';
import { initials, showsLastSession, siteName, tintSlot } from './data.ts';
import { h, srOnly, time } from './dom.ts';
import { ago, dotted, formatDay, nthTime, plural } from './format.ts';
import { gameLink } from './page.ts';

type Size = 'large' | 'small';

/** A tile with the game's initials, for a game with no art (or whose art didn't load). */
function standIn(name: string, size: Size): HTMLElement {
  return h('span', { class: `ls-art ls-stand is-${size} tint${tintSlot(name)}`, attrs: { 'aria-hidden': 'true' } }, initials(name));
}

/** The game's box art, which turns into its stand-in if the image can't be loaded. */
function art(name: string, found: GameArt | undefined, size: Size): HTMLElement {
  if (!found) return standIn(name, size);
  const img = h('img', {
    class: `ls-art is-${size}`,
    attrs: {
      src: found.src,
      // The small tiles are a fifth of the image's size: even a sharp screen needs no more.
      srcset: found.src2x && size === 'large' ? `${found.src} 1x, ${found.src2x} 2x` : undefined,
      // The game's name is printed beside it.
      alt: '',
      width: 460,
      height: 215,
      decoding: 'async',
      referrerpolicy: 'no-referrer',
    },
  });
  img.addEventListener('error', () => img.replaceWith(standIn(name, size)), { once: true });
  return img;
}

/** "Sat, Nov 21, 2026 · 11 days ago" */
function when(session: RecentSession): HTMLElement {
  return h('span', null, time(session.date, formatDay(session.date)), ` · ${ago(session.daysAgo)}`);
}

/** "New to the group", or "3rd time · 12 plays in all". */
function playLine(ctx: Ctx, name: string, play: number): HTMLElement {
  if (play === 1) return h('span', { class: 'marker is-new' }, 'New to the group');
  const total = ctx.game(name)?.plays;
  return h('span', null, dotted(nthTime(play), total !== undefined && total > play ? `${plural(total, 'play')} in all` : undefined));
}

/** The latest session: its first game large, any others in a row underneath. */
function latest(ctx: Ctx, session: RecentSession): HTMLElement {
  const [first, ...others] = session.games;
  if (!first) return h('div');
  const game = ctx.game(first.name);
  const kind = dotted(game?.style, game?.mode, game?.where);
  const extra = dotted(session.cost, session.notes);
  const site = game?.link ? siteName(game.link) : undefined;
  const link = game?.link && site ? gameLink(`Open on ${site}`, game.link) : undefined;
  link?.append(srOnly(` (${first.name}, opens in a new tab)`));

  return h(
    'div',
    { class: 'ls-main' },
    art(first.name, first.art, 'large'),
    h(
      'div',
      { class: 'ls-info' },
      h('h3', { class: 'ls-game' }, gameButton(ctx, first.name)),
      h('p', { class: 'ls-play' }, playLine(ctx, first.name, first.play)),
      kind ? h('p', { class: 'ls-kind' }, kind) : null,
      extra ? h('p', { class: 'ls-notes' }, extra) : null,
      link ? h('p', { class: 'ls-link' }, link) : null,
      others.length > 0
        ? h(
            'ul',
            { class: 'ls-also', attrs: { 'aria-label': 'Also played' } },
            ...others.map((other) =>
              h(
                'li',
                null,
                art(other.name, other.art, 'small'),
                h('span', { class: 'ls-also-text' }, gameButton(ctx, other.name), h('span', { class: 'ls-sub' }, playLine(ctx, other.name, other.play))),
              ),
            ),
          )
        : null,
    ),
  );
}

/** The session before the latest one, smaller. */
function before(ctx: Ctx, session: RecentSession): HTMLElement {
  return h(
    'div',
    { class: 'ls-before' },
    h('h3', { class: 'ls-before-title' }, 'The session before'),
    h('p', { class: 'ls-sub' }, session.session ? h('strong', null, session.session) : null, session.session ? ' · ' : null, when(session)),
    h(
      'ul',
      { class: 'ls-list' },
      ...session.games.map((game) =>
        h(
          'li',
          null,
          art(game.name, game.art, 'small'),
          h('span', { class: 'ls-also-text' }, gameButton(ctx, game.name), h('span', { class: 'ls-sub' }, playLine(ctx, game.name, game.play))),
        ),
      ),
    ),
  );
}

export function lastSessionCard(ctx: Ctx): Section {
  const [last, previous] = ctx.data.recent;
  if (!last) {
    const el = h('section', { id: 'last-session', attrs: { hidden: true } });
    return { el, update() {} };
  }
  // The scope is the session's name, the caption its date.
  const frame = card('last-session', 'Last session', dotted(formatDay(last.date), ago(last.daysAgo)), last.session ?? 'Latest');
  frame.body.append(h('div', { class: previous ? 'ls' : 'ls is-alone' }, latest(ctx, last), previous ? before(ctx, previous) : null));

  return {
    el: frame.el,
    update(slice) {
      frame.el.hidden = !showsLastSession(slice, ctx.data.today);
    },
  };
}
