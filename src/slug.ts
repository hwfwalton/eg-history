// A game's address. Every played game has a page at /games/<slug>, where the slug is made from the
// game's name: lower-case letters and digits, with single hyphens between them. stats.ts makes the
// slugs and server.ts recognises them in a request's path, both with the functions below, so the two
// cannot drift apart. Pure: no I/O, and nothing here reads the record.
//
// The page's script has its own copy of the address rule in src/client/route.ts (it cannot import
// this file: the server only serves src/client/). Change the two together.
//
// How stable an address is: a slug depends only on the game's own displayed name and on the games
// first played before it. Appending sessions or games never changes an address already handed out.
// What can change it: correcting the spelling of the game's name (in games.csv, or in sessions.csv
// for a game that games.csv doesn't list), after which the old address answers 404; and, for two
// games whose names make the same slug, any edit of older rows that changes which of them was
// played first (a session inserted or removed, a date or status corrected, the names of a row put
// in another order), after which each of the two addresses shows the other game.

/** The longest slug made or accepted, in characters. */
export const SLUG_MAX = 80;

/** The games list's address. */
export const GAMES_PATH = '/games';

/** The longest slug made from a name alone; a "-2" for a second game of that slug still fits in SLUG_MAX. */
const BASE_MAX = 64;

/** The slug of a name that has no Latin letter or digit to make one from. */
const NAMELESS = 'game';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where a game's page lives: GAMES_PATH and a slash. */
const GAME_PREFIX = `${GAMES_PATH}/`;

/**
 * The address form of a game's name: "Sins of an Empire: Trilogy" -> "sins-of-an-empire-trilogy".
 * Lower-case letters and digits, with one hyphen for every run of anything else; never empty.
 */
export function slugOf(name: string): string {
  const plain = name
    // Accents come off their letters ("Ünïcödé" -> "Unicode"), and full-width letters become plain ones.
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // A cut that lands on a hyphen must not leave it at the end.
  return plain.slice(0, BASE_MAX).replace(/-+$/, '') || NAMELESS;
}

/**
 * A slug for `name` that isn't in `taken` yet, and adds it: the plain one, else with "-2", "-3"…
 * Every candidate is checked against `taken`, so "Portal", "Portal!" and "Portal 2" come out as
 * "portal", "portal-2" and "portal-2-2". Whoever is given a slug first keeps it: hand them out in an
 * order that later additions don't change (stats.ts: first played first).
 */
export function uniqueSlug(name: string, taken: Set<string>): string {
  const base = slugOf(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

/** Whether `text` is shaped like a slug and no longer than SLUG_MAX. */
export function isSlug(text: string): boolean {
  return text.length <= SLUG_MAX && SLUG.test(text);
}

/**
 * The slug in a game page's path ("/games/among-them" -> "among-them"); undefined for every other path.
 * The path is taken as written: nothing is decoded, lower-cased or trimmed, so "/games/Among-Them" and
 * "/games/among-them/" are not game addresses.
 */
export function slugFromPath(pathname: string): string | undefined {
  // The length first: a path can be thousands of characters long, and the pattern needn't read them.
  if (!pathname.startsWith(GAME_PREFIX) || pathname.length > GAME_PREFIX.length + SLUG_MAX) return undefined;
  const slug = pathname.slice(GAME_PREFIX.length);
  return isSlug(slug) ? slug : undefined;
}

/**
 * The address meant by a Games address written with one slash too many at the end: "/games/" -> "/games",
 * "/games/among-them/" -> "/games/among-them". Undefined for every other path. The result is put together
 * from GAMES_PATH and a slug that passed isSlug, never from the path as it was written.
 */
export function withoutSlash(pathname: string): string | undefined {
  if (pathname === GAME_PREFIX) return GAMES_PATH;
  // The length first, as in slugFromPath.
  if (!pathname.endsWith('/') || pathname.length > GAME_PREFIX.length + SLUG_MAX + 1) return undefined;
  const slug = slugFromPath(pathname.slice(0, -1));
  return slug === undefined ? undefined : `${GAMES_PATH}/${slug}`;
}
