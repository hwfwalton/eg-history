import { describe, expect, it } from 'vitest';
import { GAMES_PATH, SLUG_MAX, isSlug, slugFromPath, slugOf, uniqueSlug, withoutSlash } from './slug.ts';

// Every name below is made up.
const AWKWARD = [
  ['Among Them', 'among-them'],
  ['Sins of an Empire: Trilogy', 'sins-of-an-empire-trilogy'],
  ['Ünïcödé', 'unicode'],
  ['Pokémon Unite', 'pokemon-unite'],
  // "é" typed as "e" plus a combining accent.
  ['Poke\u0301mon Unite', 'pokemon-unite'],
  ['🎲 Dice 🎲', 'dice'],
  ['原神', 'game'],
  ['', 'game'],
  ['   ', 'game'],
  ['---', 'game'],
  ['<b>Bold</b> & Co', 'b-bold-b-co'],
  ['"Quoted" Game', 'quoted-game'],
  ['__proto__', 'proto'],
  ['constructor', 'constructor'],
  ['toString', 'tostring'],
  ['=cmd|x', 'cmd-x'],
  ['404: Daybreak', '404-daybreak'],
  ['  A   B  ', 'a-b'],
  // Full-width letters are the plain ones to NFKD.
  ['ｆｕｌｌ ｗｉｄｔｈ', 'full-width'],
  ['../../etc/passwd', 'etc-passwd'],
  ['a/b?c#d%2Fe', 'a-b-c-d-2fe'],
  ['line\r\nbreak\ttab', 'line-break-tab'],
] as const;

const A80 = 'a'.repeat(SLUG_MAX);
const A81 = 'a'.repeat(SLUG_MAX + 1);

describe('slugOf', () => {
  it.each(AWKWARD)('%j is %s', (name, slug) => {
    expect(slugOf(name)).toBe(slug);
  });

  it('only ever makes something shaped like a slug', () => {
    for (const [name] of AWKWARD) expect(isSlug(slugOf(name)), name).toBe(true);
  });

  it('cuts a very long name to 64 characters', () => {
    const long = `${'Very '.repeat(20_000)}Long Game`;
    expect(long).toHaveLength(100_009);
    const slug = slugOf(long);
    expect(slug.length).toBeLessThanOrEqual(64);
    expect(isSlug(slug)).toBe(true);
    expect(slugOf('x'.repeat(200))).toBe('x'.repeat(64));
  });

  it('leaves no hyphen at the end when the cut lands on one', () => {
    // 63 letters, then a space where the 64th character would be.
    expect(slugOf(`${'a'.repeat(63)} tail`)).toBe('a'.repeat(63));
    expect(slugOf(`${'a'.repeat(64)} tail`)).toBe('a'.repeat(64));
    expect(slugOf(`${'a'.repeat(62)} b tail`)).toBe(`${'a'.repeat(62)}-b`);
  });

  it('gives the same slug however the name is cased or spaced', () => {
    expect(slugOf('AMONG   THEM')).toBe(slugOf(' among them '));
  });
});

describe('uniqueSlug', () => {
  it('gives the plain slug when it is free, and takes it', () => {
    const taken = new Set<string>();
    expect(uniqueSlug('Among Them', taken)).toBe('among-them');
    expect([...taken]).toEqual(['among-them']);
  });

  it('numbers the later ones, never onto a slug that is already taken', () => {
    const taken = new Set<string>();
    expect(['Portal', 'Portal!', 'Portal 2', 'PORTAL?', 'Portal 2!'].map((name) => uniqueSlug(name, taken))).toEqual([
      'portal',
      'portal-2',
      'portal-2-2',
      'portal-3',
      'portal-2-3',
    ]);
    expect(taken.size).toBe(5);
  });

  it('tells apart two names with no Latin letters', () => {
    const taken = new Set<string>();
    expect(uniqueSlug('原神', taken)).toBe('game');
    expect(uniqueSlug('🎲', taken)).toBe('game-2');
    // A game that is really called "Game 2" comes after them.
    expect(uniqueSlug('Game 2', taken)).toBe('game-2-2');
  });

  it('always fits: 64 characters and a number are still a slug', () => {
    const taken = new Set<string>();
    const slugs = Array.from({ length: 12 }, () => uniqueSlug('x'.repeat(300), taken));
    expect(slugs[0]).toBe('x'.repeat(64));
    expect(slugs.at(-1)).toBe(`${'x'.repeat(64)}-12`);
    expect(new Set(slugs).size).toBe(12);
    for (const slug of slugs) expect(isSlug(slug), slug).toBe(true);
  });
});

describe('isSlug', () => {
  it.each(['a', 'a-b', 'a1-2b', '0', 'among-them', 'constructor', A80])('accepts %j', (text) => {
    expect(isSlug(text)).toBe(true);
  });

  it.each(['', '-', '-a', 'a-', 'a--b', 'A', 'a_b', 'a.b', 'a/b', 'é', ' a', 'a ', 'a\n', 'a%20b', '__proto__', A81])('refuses %j', (text) => {
    expect(isSlug(text)).toBe(false);
  });
});

describe('slugFromPath', () => {
  it('reads the slug of a game address', () => {
    expect(slugFromPath('/games/among-them')).toBe('among-them');
    expect(slugFromPath('/games/a')).toBe('a');
    expect(slugFromPath(`/games/${A80}`)).toBe(A80);
  });

  it.each([
    '/games',
    '/games/',
    '/games/Among-Them',
    '/games/among-them/',
    '/games/a/b',
    '/games/%61b',
    '/games/a--b',
    '/games/-a',
    '/games/a-',
    '/games/__proto__',
    '/games/a.css',
    '/games/a?b',
    // Nothing is trimmed off either end.
    '/games/a ',
    '/games/ a',
    '/games/a\n',
    '/games/\ta',
    ' /games/a',
    '/gamesx/a',
    '/Games/a',
    'games/a',
    '//games/a',
    '/',
    '',
    `/games/${A81}`,
    `/games/${'a'.repeat(9_000)}`,
  ])('has none for %j', (path) => {
    expect(slugFromPath(path)).toBeUndefined();
  });
});

describe('withoutSlash', () => {
  it('takes the one slash too many off a Games address', () => {
    expect(withoutSlash('/games/')).toBe('/games');
    expect(withoutSlash('/games/among-them/')).toBe('/games/among-them');
    expect(withoutSlash(`/games/${A80}/`)).toBe(`/games/${A80}`);
  });

  it.each([
    '/games',
    '/games/among-them',
    '/games//',
    '/games/among-them//',
    '/games/a/b/',
    '/games/Among-Them/',
    '/games/a--b/',
    '/games/%61b/',
    '/games/__proto__/',
    // Nothing is trimmed off either end of the slug, or after the slash.
    '/games/a /',
    '/games/ a/',
    '/games/a\n/',
    '/games/a/ ',
    '/games/a/\n',
    ' /games/a/',
    ' /games/',
    '/gamesx/',
    '/Games/',
    '/',
    '',
    `/games/${A81}/`,
    `/games/${'a'.repeat(9_000)}/`,
  ])('has nothing to say about %j', (path) => {
    expect(withoutSlash(path)).toBeUndefined();
  });

  it('only ever answers with one of our own addresses', () => {
    for (const path of ['/games/', '/games/among-them/', '/games/a/', `/games/${A80}/`, '/games/constructor/']) {
      const meant = withoutSlash(path);
      expect(meant === GAMES_PATH || slugFromPath(meant ?? '') !== undefined, path).toBe(true);
    }
  });
});
