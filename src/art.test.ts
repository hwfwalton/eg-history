import { describe, expect, it, vi } from 'vitest';
import { ART_ORIGIN, createArtLookup, steamAppId, steamFromItem, withArt } from './art.ts';
import { buildHistory } from './stats.ts';
import type { GameInfo, HistoryData, SessionRow, SteamInfo } from './types.ts';

// Shaped like Steam's GetItems answers; every app id and hash below is made up.
const BASE = `${ART_ORIGIN}/store_item_assets/steam/apps`;

function item(appid: number, assets: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) {
  return { item_type: 0, id: appid, success: 1, appid, ...(assets && { assets }), ...extra };
}

const OLD_GAME = item(111, {
  asset_url_format: 'steam/apps/111/${FILENAME}?t=1700000000',
  main_capsule: 'capsule_616x353.jpg',
  header: 'header.jpg',
  library_hero: 'library_hero.jpg',
});

const NEW_GAME = item(222, {
  asset_url_format: 'steam/apps/222/${FILENAME}?t=1790000000',
  header: '0123456789abcdef0123456789abcdef01234567/header.jpg',
  header_2x: '0123456789abcdef0123456789abcdef01234567/header_2x.jpg',
});

/** "Now" for the release dates below, in milliseconds and as Steam's seconds. */
const NOW = Date.parse('2031-01-12T12:00:00Z');
const seconds = (iso: string): number => Date.parse(iso) / 1000;

const HASH = 'fedcba9876543210fedcba9876543210fedcba98';
const FULL_ASSETS = {
  asset_url_format: 'steam/apps/777/${FILENAME}?t=1795000000',
  header: `${HASH}/header.jpg`,
  header_2x: `${HASH}/header_2x.jpg`,
  main_capsule: `${HASH}/capsule_616x353.jpg`,
  main_capsule_2x: `${HASH}/capsule_616x353_2x.jpg`,
  library_capsule: `${HASH}/library_capsule.jpg`,
  library_capsule_2x: `${HASH}/library_capsule_2x.jpg`,
  library_hero: `${HASH}/library_hero.jpg`,
  library_hero_2x: `${HASH}/library_hero_2x.jpg`,
  // Not a file name, and never used as one.
  community_icon: HASH,
  page_background_path: 'app/777?t=1795000000',
  last_modified: 1795000000,
};

const FULL_WORDS = {
  basic_info: { short_description: 'Lay a railway across a made-up island.\r\nThen keep it running.', developers: [{ name: 'Made-Up Studio' }] },
  release: { steam_release_date: seconds('2029-03-01T17:00:00Z'), original_release_date: 0 },
};

/** A game with everything Steam can list, while a promotion has replaced its banner. */
const FULL_GAME = item(
  777,
  { ...FULL_ASSETS, header: `${HASH}/header_alt_assets_3.jpg`, header_2x: `${HASH}/header_alt_assets_3_2x.jpg` },
  { assets_without_overrides: FULL_ASSETS, ...FULL_WORDS },
);

const FULL: SteamInfo = {
  banner: { src: `${BASE}/777/${HASH}/header.jpg?t=1795000000`, src2x: `${BASE}/777/${HASH}/header_2x.jpg?t=1795000000` },
  portrait: { src: `${BASE}/777/${HASH}/library_capsule.jpg?t=1795000000`, src2x: `${BASE}/777/${HASH}/library_capsule_2x.jpg?t=1795000000` },
  hero: { src: `${BASE}/777/${HASH}/library_hero.jpg?t=1795000000` },
  description: 'Lay a railway across a made-up island. Then keep it running.',
  released: 2029,
};

const OLD_BANNER = { src: `${BASE}/111/header.jpg?t=1700000000` };

function answer(items: unknown[], status = 200): Response {
  return new Response(JSON.stringify({ response: { store_items: items } }), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeFetch(...replies: (Response | Error)[]) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const reply = replies.shift();
    if (!reply) throw new Error('no more replies');
    if (reply instanceof Error) throw reply;
    return reply;
  });
}

/** Lets lookups running in the background finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The app ids a call to the fake fetch asked for. */
function askedFor(call: unknown[]): number[] {
  const url = new URL(String(call[0]));
  const input = JSON.parse(url.searchParams.get('input_json') ?? '{}') as { ids: { appid: number }[] };
  return input.ids.map((id) => id.appid);
}

/** A plain banner for any app, as Steam would list it at a given time. */
function plain(appid: number, t = 1700000000) {
  return item(appid, { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=${t}`, header: 'header.jpg' });
}

/** A fake Steam that answers every request with a banner for each app asked about, unless `fails` says no. */
function steam(options: { t?: () => number; fails?: (ids: number[]) => boolean } = {}) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const ids = askedFor([url]);
    if (options.fails?.(ids)) throw new Error('offline');
    return answer(ids.map((id) => plain(id, options.t?.())));
  });
}

const DAY = 24 * 3600_000;
const MINUTE = 60_000;

describe('steamAppId', () => {
  it('reads the app id of a Steam store page', () => {
    expect(steamAppId('https://store.steampowered.com/app/1097770/')).toBe(1097770);
    expect(steamAppId('https://store.steampowered.com/app/1097770/Aeolis_Tournament/')).toBe(1097770);
    expect(steamAppId('https://store.steampowered.com/app/1097770')).toBe(1097770);
    expect(steamAppId('http://STORE.steampowered.com/app/42?l=french')).toBe(42);
    expect(steamAppId('  https://store.steampowered.com/app/42/  ')).toBe(42);
  });

  it('leaves out every other link', () => {
    expect(steamAppId(undefined)).toBeUndefined();
    expect(steamAppId('')).toBeUndefined();
    expect(steamAppId('https://skribbl.io/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com/bundle/232/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com/app/abc/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com/app/0/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com/app/12345678901/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com.example.org/app/42/')).toBeUndefined();
    expect(steamAppId('https://example.org/?https://store.steampowered.com/app/42/')).toBeUndefined();
    expect(steamAppId('https://store.steampowered.com/app/42x/')).toBeUndefined();
  });
});

describe('steamFromItem: the pictures', () => {
  it('uses the header as the banner, at twice the size too when there is one', () => {
    expect(steamFromItem(OLD_GAME, 111, NOW)?.banner).toEqual({ src: `${BASE}/111/header.jpg?t=1700000000` });
    expect(steamFromItem(NEW_GAME, 222, NOW)?.banner).toEqual({
      src: `${BASE}/222/0123456789abcdef0123456789abcdef01234567/header.jpg?t=1790000000`,
      src2x: `${BASE}/222/0123456789abcdef0123456789abcdef01234567/header_2x.jpg?t=1790000000`,
    });
  });

  it('falls back to the main capsule', () => {
    const capsuleOnly = item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', main_capsule: 'capsule_616x353.jpg', main_capsule_2x: 'capsule_616x353_2x.jpg' });
    expect(steamFromItem(capsuleOnly, 5, NOW)).toEqual({ banner: { src: `${BASE}/5/capsule_616x353.jpg`, src2x: `${BASE}/5/capsule_616x353_2x.jpg` } });
  });

  it('reads every part of an item that has them all', () => {
    expect(steamFromItem(FULL_GAME, 777, NOW)).toEqual(FULL);
  });

  it('prefers the banner without a promotion on it', () => {
    expect(steamFromItem(FULL_GAME, 777, NOW)?.banner?.src).toBe(`${BASE}/777/${HASH}/header.jpg?t=1795000000`);
    // The normal art has no double size, the promotion has: the normal one is still the banner.
    const { header_2x: _, ...single } = FULL_ASSETS;
    expect(steamFromItem({ ...FULL_GAME, assets_without_overrides: single }, 777, NOW)?.banner).toEqual({ src: `${BASE}/777/${HASH}/header.jpg?t=1795000000` });
  });

  it('uses the banner it has when the one without overrides is missing or unusable', () => {
    const promoted = { src: `${BASE}/777/${HASH}/header_alt_assets_3.jpg?t=1795000000`, src2x: `${BASE}/777/${HASH}/header_alt_assets_3_2x.jpg?t=1795000000` };
    const { header: _, ...headerless } = FULL_ASSETS;
    for (const assets_without_overrides of [
      undefined,
      null,
      'header.jpg',
      {},
      headerless,
      { ...FULL_ASSETS, header: '../header.jpg' },
      // Each assets object is checked with its own format: this one names another app's folder.
      { ...FULL_ASSETS, asset_url_format: 'steam/apps/778/${FILENAME}?t=1795000000' },
      { ...FULL_ASSETS, asset_url_format: undefined },
    ]) {
      expect(steamFromItem({ ...FULL_GAME, assets_without_overrides }, 777, NOW)?.banner).toEqual(promoted);
    }
  });

  it('falls back to the main capsule only when neither object has a header', () => {
    const { header: _h, header_2x: _h2, ...headerless } = FULL_ASSETS;
    const info = steamFromItem(item(777, headerless, { assets_without_overrides: headerless }), 777, NOW);
    expect(info?.banner).toEqual({ src: `${BASE}/777/${HASH}/capsule_616x353.jpg?t=1795000000`, src2x: `${BASE}/777/${HASH}/capsule_616x353_2x.jpg?t=1795000000` });
  });

  it('leaves out a double size that is the same file', () => {
    const same = item(5, {
      asset_url_format: 'steam/apps/5/${FILENAME}?t=1700000000',
      header: 'header.jpg',
      header_2x: 'header.jpg',
      library_capsule: 'portrait.png',
      library_capsule_2x: 'portrait.png',
    });
    expect(steamFromItem(same, 5, NOW)).toEqual({ banner: { src: `${BASE}/5/header.jpg?t=1700000000` }, portrait: { src: `${BASE}/5/portrait.png?t=1700000000` } });
    expect(steamFromItem(same, 5, NOW)?.banner).not.toHaveProperty('src2x');
  });

  it('uses the library capsule as the portrait', () => {
    expect(steamFromItem(FULL_GAME, 777, NOW)?.portrait).toEqual(FULL.portrait);
    const single = item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', library_capsule: 'library_600x900.jpg' });
    expect(steamFromItem(single, 5, NOW)).toEqual({ portrait: { src: `${BASE}/5/library_600x900.jpg` } });
    // The portrait is not looked for among the files without overrides.
    expect(steamFromItem(item(5, undefined, { assets_without_overrides: single.assets }), 5, NOW)).toBeUndefined();
  });

  it('uses the library hero, never at twice the size', () => {
    expect(steamFromItem(FULL_GAME, 777, NOW)?.hero).toEqual({ src: `${BASE}/777/${HASH}/library_hero.jpg?t=1795000000` });
    expect(steamFromItem(FULL_GAME, 777, NOW)?.hero).not.toHaveProperty('src2x');
    expect(steamFromItem(OLD_GAME, 111, NOW)?.hero).toEqual({ src: `${BASE}/111/library_hero.jpg?t=1700000000` });
    expect(steamFromItem(NEW_GAME, 222, NOW)).not.toHaveProperty('hero');
  });

  it('has nothing for an item without anything usable', () => {
    expect(steamFromItem(null, 5, NOW)).toBeUndefined();
    expect(steamFromItem(undefined, 5, NOW)).toBeUndefined();
    expect(steamFromItem('header.jpg', 5, NOW)).toBeUndefined();
    expect(steamFromItem(42, 5, NOW)).toBeUndefined();
    expect(steamFromItem([], 5, NOW)).toBeUndefined();
    expect(steamFromItem(item(5, undefined), 5, NOW)).toBeUndefined();
    expect(steamFromItem(item(5, { asset_url_format: 'steam/apps/5/${FILENAME}' }), 5, NOW)).toBeUndefined();
    expect(steamFromItem(item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', header: 42 }), 5, NOW)).toBeUndefined();
    expect(steamFromItem(item(5, 'header.jpg' as never, { basic_info: 'text', release: 2029 }), 5, NOW)).toBeUndefined();
    // What Steam answers for an app it doesn't have.
    expect(steamFromItem({ item_type: 0, id: 5, success: 15, visible: false, name: '', store_url_path: 'app/0/', appid: 0 }, 5, NOW)).toBeUndefined();
  });

  const BAD_FILES = [
    '../../../evil.jpg',
    '..%2Fevil.jpg',
    'https://example.org/header.jpg',
    '//example.org/header.jpg',
    'header.jpg?x=1',
    'header.jpg#x',
    'a b/header.jpg',
    'header.svg',
    'header.jpg\n',
    'a/../header.jpg',
    '/header.jpg',
    '',
    HASH,
    // A percent sign is not part of a file name, whatever it would decode to.
    'a%2Fheader.jpg',
    '%2e%2e/header.jpg',
    'header%00.jpg',
    '%68eader.jpg',
    // Longer than any file name of Steam's (201 characters).
    `${'a'.repeat(197)}.jpg`,
  ];

  it('only ever addresses the app’s own folder on Steam’s image server', () => {
    const format = 'steam/apps/5/${FILENAME}';
    for (const header of BAD_FILES) expect(steamFromItem(item(5, { asset_url_format: format, header }), 5, NOW)).toBeUndefined();

    // Another app's folder, another server, or a format that isn't Steam's (also with Steam's own at its end).
    for (const asset_url_format of [
      'steam/apps/6/${FILENAME}',
      'https://example.org/${FILENAME}',
      'steam/apps/5/${FILENAME}?t=1&x=2',
      'steam/apps/5/../6/${FILENAME}',
      'steam/apps/5/${FILENAME}/..',
      'https://example.org/steam/apps/5/${FILENAME}',
      '//example.org/steam/apps/5/${FILENAME}',
      '/steam/apps/5/${FILENAME}',
      '../steam/apps/5/${FILENAME}',
    ]) {
      expect(steamFromItem(item(5, { asset_url_format, header: 'header.jpg', library_capsule: 'library_capsule.jpg', library_hero: 'library_hero.jpg' }), 5, NOW)).toBeUndefined();
    }
    // And never the folder of an app other than the one that was asked about.
    expect(steamFromItem(FULL_GAME, 778, NOW)).toEqual({ description: FULL.description, released: FULL.released });
  });

  it('refuses a file name longer than any of Steam’s, however long, without failing', () => {
    const named = (header: string) => steamFromItem(item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', header }), 5, NOW);
    // 200 characters pass, 201 do not. (Steam's own are a 40-character folder and a short name.)
    expect(named(`${'a'.repeat(196)}.jpg`)?.banner?.src).toBe(`${BASE}/5/${'a'.repeat(196)}.jpg`);
    expect(named(`${'a/'.repeat(97)}ab.jpg`)?.banner?.src).toHaveLength(`${BASE}/5/`.length + 200);
    expect(named(`${'a'.repeat(197)}.jpg`)).toBeUndefined();
    expect(named(`${'a/'.repeat(98)}b.jpg`)).toBeUndefined();
    // Megabytes of folders: left to the pattern, this would run out of stack and take the whole answer with it.
    expect(named(`${'a/'.repeat(4_000_000)}x.jpg`)).toBeUndefined();
    expect(named(`${'a'.repeat(10_000_000)}.jpg`)).toBeUndefined();
  });

  it.each(['header', 'header_2x', 'library_capsule', 'library_capsule_2x', 'library_hero'] as const)('refuses a bad file name for %s on its own', (key) => {
    const part = ({ header: 'banner', header_2x: 'banner', library_capsule: 'portrait', library_capsule_2x: 'portrait', library_hero: 'hero' } as const)[key];
    for (const file of BAD_FILES) {
      const info = steamFromItem(item(777, { ...FULL_ASSETS, [key]: file }, FULL_WORDS), 777, NOW);
      // A bad double size leaves the picture itself; a bad picture leaves that part out. The rest stays.
      const expected: SteamInfo = { ...FULL };
      if (key.endsWith('_2x')) expected[part] = { src: FULL[part]?.src ?? '' };
      else delete expected[part];
      // The banner has another file to fall back on.
      if (key === 'header') expected.banner = { src: `${BASE}/777/${HASH}/capsule_616x353.jpg?t=1795000000`, src2x: `${BASE}/777/${HASH}/capsule_616x353_2x.jpg?t=1795000000` };
      expect(info, `${key}: ${JSON.stringify(file)}`).toEqual(expected);
      for (const address of JSON.stringify(info).match(/https:[^"]+/g) ?? []) {
        expect(address).toMatch(/^https:\/\/shared\.akamai\.steamstatic\.com\/store_item_assets\/steam\/apps\/777\/[0-9a-f]{40}\/[a-z0-9_]+\.jpg\?t=1795000000$/);
      }
    }
  });

  it('keeps the description and the year when the pictures cannot be addressed', () => {
    for (const asset_url_format of ['steam/apps/778/${FILENAME}', 'https://example.org/${FILENAME}', '', 42, undefined]) {
      const assets = { ...FULL_ASSETS, asset_url_format };
      expect(steamFromItem({ ...FULL_GAME, assets, assets_without_overrides: assets }, 777, NOW)).toEqual({ description: FULL.description, released: 2029 });
    }
    expect(steamFromItem(item(777, undefined, { basic_info: FULL_WORDS.basic_info }), 777, NOW)).toEqual({ description: FULL.description });
  });
});

describe('steamFromItem: the description', () => {
  const described = (short_description: unknown) => steamFromItem(item(5, undefined, { basic_info: { short_description } }), 5, NOW)?.description;

  it('puts the text on one line', () => {
    expect(described('One.\r\nTwo.\r\n\r\nThree\tfour\u0007five\u2028six \u0085 seven\u2029eight\n')).toBe('One. Two. Three four five six seven eight');
    expect(described('  padded   inside  and out  ')).toBe('padded inside and out');
    expect(described('non\u00A0breaking')).toBe('non breaking');
  });

  it('drops characters that take no room', () => {
    expect(described('Co\u200B-op\u200B \u200Bcaves\uFEFF')).toBe('Co-op caves');
    expect(described('\uFEFFStarts with a mark')).toBe('Starts with a mark');
  });

  it('keeps text that looks like HTML as the text it is', () => {
    for (const text of ['<b>x</b> &amp; y', '<script>alert(1)</script>', 'Bread & Butter’s "café" – 🎲 日本語', '[b]bold[/b] &lt;3', '<img src=x onerror=alert(1)>']) {
      expect(described(text)).toBe(text);
    }
  });

  it('cuts a text longer than 400 characters, with an ellipsis', () => {
    expect(described('x'.repeat(400))).toBe('x'.repeat(400));
    expect(described('x'.repeat(401))).toBe(`${'x'.repeat(399)}…`);
    expect(described('x'.repeat(100_000))).toHaveLength(400);
    // No space is left before the ellipsis, and no half of an emoji.
    expect(described(`${'x'.repeat(398)} ${'y'.repeat(10)}`)).toBe(`${'x'.repeat(398)}…`);
    expect(described(`${'x'.repeat(398)}🎲${'y'.repeat(10)}`)).toBe(`${'x'.repeat(398)}…`);
    expect(described(`${'x'.repeat(397)}🎲${'y'.repeat(10)}`)).toBe(`${'x'.repeat(397)}🎲…`);
    // Measured after tidying: 402 characters as Steam sent them, 400 as they are shown.
    expect(described(`${'x'.repeat(200)}\r\n${'y'.repeat(199)}\u200B`)).toBe(`${'x'.repeat(200)} ${'y'.repeat(199)}`);
  });

  it('has none for an empty text or anything that is not text', () => {
    for (const nothing of ['', '   ', '\r\n', '\u200B\uFEFF', '\u0000', 42, null, undefined, true, ['text'], { text: 'text' }]) {
      expect(described(nothing)).toBeUndefined();
    }
    for (const basic_info of [undefined, null, 'A description', 42, [], {}]) {
      expect(steamFromItem(item(5, undefined, { basic_info }), 5, NOW)).toBeUndefined();
    }
  });
});

describe('steamFromItem: the release year', () => {
  const released = (release: unknown, nowMs = NOW) => steamFromItem(item(5, undefined, { release }), 5, nowMs)?.released;

  it('is the year of the release on Steam, in UTC', () => {
    expect(released({ steam_release_date: seconds('2020-09-13T12:26:40Z') })).toBe(2020);
    expect(released({ steam_release_date: seconds('2020-01-01T00:00:00Z') })).toBe(2020);
    expect(released({ steam_release_date: seconds('2019-12-31T23:59:59Z') })).toBe(2019);
    expect(released({ steam_release_date: 1 })).toBe(1970);
  });

  it('is the year of the original release when that is earlier', () => {
    // A made-up game of 2001 that came to Steam in 2012.
    expect(released({ steam_release_date: seconds('2012-03-01T18:00:00Z'), original_release_date: seconds('2001-06-01T07:00:00Z') })).toBe(2001);
    expect(released({ original_release_date: seconds('2001-06-01T07:00:00Z'), steam_release_date: seconds('2012-03-01T18:00:00Z') })).toBe(2001);
  });

  it.each([
    ['0 (Steam’s "unknown")', 0],
    ['missing', undefined],
    ['later', seconds('2015-01-01T00:00:00Z')],
    ['after now', seconds('2031-06-01T00:00:00Z')],
    ['a fraction', 991378800.5],
    ['a string', '991378800'],
    ['negative', -991378800],
    ['not a date', Number.NaN],
    ['null', null],
  ])('is the Steam year when the original date is %s', (_, original_release_date) => {
    expect(released({ steam_release_date: seconds('2012-03-01T18:00:00Z'), original_release_date })).toBe(2012);
  });

  it('is the original year when only that date can be used', () => {
    for (const steam_release_date of [0, undefined, -1, 1330624800.5, '1330624800', seconds('2031-06-01T00:00:00Z'), null]) {
      expect(released({ steam_release_date, original_release_date: seconds('2001-06-01T07:00:00Z') })).toBe(2001);
    }
  });

  it('has none for a game that is not out yet, whatever its dates say', () => {
    expect(released({ is_coming_soon: true })).toBeUndefined();
    expect(released({ is_coming_soon: true, steam_release_date: seconds('2012-03-01T18:00:00Z'), original_release_date: seconds('2001-06-01T07:00:00Z') })).toBeUndefined();
    // A placeholder date, a few weeks ahead.
    expect(released({ steam_release_date: seconds('2031-02-28T08:00:00Z') })).toBeUndefined();
    // Only `true` means coming soon.
    expect(released({ is_coming_soon: false, steam_release_date: seconds('2012-03-01T18:00:00Z') })).toBe(2012);
    expect(released({ is_coming_soon: 'true', steam_release_date: seconds('2012-03-01T18:00:00Z') })).toBe(2012);
  });

  it('counts "not after now" to the second', () => {
    const at = seconds('2031-01-12T12:00:00Z');
    expect(released({ steam_release_date: at })).toBe(2031);
    expect(released({ steam_release_date: at + 1 })).toBeUndefined();
    expect(released({ steam_release_date: at }, NOW - 1)).toBeUndefined();
  });

  it('has none when neither date can be used, or there is no release at all', () => {
    for (const date of [0, -1, 1330624800.5, '1330624800', seconds('2031-06-01T00:00:00Z'), Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY, undefined, null, {}]) {
      expect(released({ steam_release_date: date, original_release_date: date })).toBeUndefined();
    }
    for (const release of [undefined, null, 2012, '2012', [], {}]) expect(released(release)).toBeUndefined();
    // Later than any year the page would print, even with a clock that is far off.
    expect(released({ steam_release_date: seconds('2101-01-01T00:00:00Z') }, Date.parse('2200-01-01T00:00:00Z'))).toBeUndefined();
  });

  it('ignores the start of early access', () => {
    const release = { steam_release_date: seconds('2024-04-18T17:00:00Z'), original_steam_release_date: seconds('2022-02-09T17:00:00Z') };
    expect(released(release)).toBe(2024);
    expect(released({ original_steam_release_date: seconds('2022-02-09T17:00:00Z') })).toBeUndefined();
  });
});

describe('createArtLookup', () => {
  it('asks Steam once for every app, and keeps the answer', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME]));
    let now = 1_000;
    const lookup = createArtLookup({ fetch, now: () => now });

    const found = await lookup.find([111, 222, 111]);
    expect([...found.keys()].sort()).toEqual([111, 222]);
    expect(found.get(111)).toEqual({ banner: OLD_BANNER, hero: { src: `${BASE}/111/library_hero.jpg?t=1700000000` } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(askedFor(fetch.mock.calls[0] ?? [])).toEqual([111, 222]);
    expect(String(fetch.mock.calls[0]?.[0])).toMatch(/^https:\/\/api\.steampowered\.com\/IStoreBrowseService\/GetItems\/v1\/\?input_json=/);

    now += 3600_000;
    expect((await lookup.find([222])).get(222)).toEqual(found.get(222));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks for the pictures, the description and the release, and sends nothing but the app ids', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME]));
    await createArtLookup({ fetch }).find([111, 222]);

    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(`${url.origin}${url.pathname}`).toBe('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/');
    expect([...url.searchParams.keys()]).toEqual(['input_json']);
    expect(url.hash).toBe('');
    expect(JSON.parse(url.searchParams.get('input_json') ?? '')).toEqual({
      ids: [{ appid: 111 }, { appid: 222 }],
      context: { language: 'english', country_code: 'US' },
      data_request: { include_assets: true, include_assets_without_overrides: true, include_basic_info: true, include_release: true },
    });
    const init = fetch.mock.calls[0]?.[1];
    expect(Object.keys(init ?? {}).sort()).toEqual(['headers', 'signal']);
    expect(init?.headers).toEqual({ Accept: 'application/json' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('answers with everything Steam has for an app', async () => {
    const fetch = fakeFetch(answer([FULL_GAME, OLD_GAME]));
    const found = await createArtLookup({ fetch, now: () => NOW }).find([777, 111]);
    expect(found.get(777)).toEqual(FULL);
    expect(found.get(111)).toEqual({ banner: OLD_BANNER, hero: { src: `${BASE}/111/library_hero.jpg?t=1700000000` } });
  });

  it('compares release dates with its own clock', async () => {
    const release = { steam_release_date: seconds('2031-02-01T00:00:00Z') };
    const before = createArtLookup({ fetch: fakeFetch(answer([item(5, undefined, { release })])), now: () => NOW });
    expect((await before.find([5])).size).toBe(0);
    const after = createArtLookup({ fetch: fakeFetch(answer([item(5, undefined, { release })])), now: () => Date.parse('2031-02-02T00:00:00Z') });
    expect((await after.find([5])).get(5)).toEqual({ released: 2031 });
  });

  it('asks again a day later, only for what it needs', async () => {
    const fetch = fakeFetch(answer([OLD_GAME]), answer([NEW_GAME]), answer([OLD_GAME]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now });
    await lookup.find([111]);
    await lookup.find([111, 222]);
    expect(askedFor(fetch.mock.calls[1] ?? [])).toEqual([222]);

    now += 24 * 3600_000;
    await lookup.find([111]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('remembers that a game has no art', async () => {
    const fetch = fakeFetch(answer([item(333, undefined), { id: 444, success: 9 }]), answer([item(333, undefined)]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, retryMs: 15 * MINUTE });
    expect((await lookup.find([333, 444])).size).toBe(0);
    expect((await lookup.find([333, 444])).size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    // For a whole day, not just until the next retry: it never had anything to lose.
    now += DAY - 1;
    expect((await lookup.find([333, 444])).size).toBe(0);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    now += 1;
    await lookup.find([333, 444]);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(askedFor(fetch.mock.calls[1] ?? [])).toEqual([333, 444]);
  });

  it('never fails, and waits before asking again', async () => {
    const warn = vi.fn();
    const fetch = fakeFetch(new Error('offline'), answer([], 503), new Response('not json'), answer([OLD_GAME]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, retryMs: 60_000, log: { warn } });

    expect((await lookup.find([111])).size).toBe(0);
    expect((await lookup.find([111])).size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe("History page: couldn't look up game art on Steam (offline)");

    // From now on the lookup runs in the background: the answer after it has the art.
    for (const expected of ['HTTP 503', 'not valid JSON']) {
      now += 60_000;
      expect((await lookup.find([111])).size).toBe(0);
      await settle();
      expect(String(warn.mock.calls.at(-1)?.[0])).toContain(expected);
    }
    now += 60_000;
    expect((await lookup.find([111])).size).toBe(0);
    await settle();
    expect((await lookup.find([111])).size).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('asks again sooner while Steam has never answered about an app, after twice as long each time', async () => {
    // As when the site starts before its network is up: nothing is known yet, so there is nothing to show.
    const warn = vi.fn();
    const fetch = fakeFetch(...Array.from({ length: 8 }, () => new Error('offline')), answer([OLD_GAME]), new Error('offline'), answer([OLD_GAME]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, retryMs: 15 * MINUTE, log: { warn } });
    /** How many requests have gone to Steam `ms` later, once a visitor has come by. */
    const askedAfter = async (ms: number) => {
      now += ms;
      await lookup.find([111]);
      await settle();
      return fetch.mock.calls.length;
    };

    expect(await askedAfter(0)).toBe(1);
    let asked = 1;
    // Half a minute, a minute, two… and never longer than the usual wait after a failure.
    for (const wait of [MINUTE / 2, MINUTE, 2 * MINUTE, 4 * MINUTE, 8 * MINUTE, 15 * MINUTE, 15 * MINUTE]) {
      expect(await askedAfter(wait - 1)).toBe(asked);
      asked += 1;
      expect(await askedAfter(1)).toBe(asked);
    }
    expect(warn).toHaveBeenCalledTimes(8);
    expect((await lookup.find([111])).size).toBe(0);

    // Steam is back: from here on a failure waits the usual time, however short the first waits were.
    expect(await askedAfter(15 * MINUTE)).toBe(9);
    expect((await lookup.find([111])).get(111)?.banner).toEqual(OLD_BANNER);
    expect(await askedAfter(DAY)).toBe(10);
    expect(await askedAfter(15 * MINUTE - 1)).toBe(10);
    expect(await askedAfter(1)).toBe(11);
  });

  it('waits the usual time after a failure once Steam has answered about an app, even with nothing', async () => {
    const fetch = fakeFetch(answer([item(333, undefined)]), new Error('offline'), answer([item(333, undefined)]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, retryMs: 15 * MINUTE, log: { warn() {} } });
    await lookup.find([333]);
    for (const [wait, asked] of [
      [DAY, 2],
      [15 * MINUTE - 1, 2],
      [1, 3],
    ] as const) {
      now += wait;
      await lookup.find([333]);
      await settle();
      expect(fetch).toHaveBeenCalledTimes(asked);
    }
  });

  it('answers from what it knows while it asks again, and says when the answer is in', async () => {
    const onUpdate = vi.fn();
    const fetch = fakeFetch(answer([OLD_GAME]), answer([plain(111, 1800000000)]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, onUpdate });

    expect((await lookup.find([111])).get(111)?.banner?.src).toContain('?t=1700000000');
    expect(onUpdate).not.toHaveBeenCalled(); // it waited for the first answer

    now += 25 * 3600_000;
    expect((await lookup.find([111])).get(111)?.banner?.src).toContain('?t=1700000000');
    // Asked once, however often the page asks meanwhile.
    expect((await lookup.find([111])).get(111)?.banner?.src).toContain('?t=1700000000');
    expect(fetch).toHaveBeenCalledTimes(2);
    await settle();
    expect(onUpdate).toHaveBeenCalled();
    // An answer with fewer parts than the last one replaces it: this one lists no hero.
    expect((await lookup.find([111])).get(111)).toEqual({ banner: { src: `${BASE}/111/header.jpg?t=1800000000` } });
  });

  it("doesn't hold the page up while Steam is slow", async () => {
    const onUpdate = vi.fn();
    let reply: (response: Response) => void = () => {};
    const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) => new Promise<Response>((resolve) => (reply = resolve)));
    const lookup = createArtLookup({ fetch, waitMs: 20, onUpdate });

    const started = performance.now();
    expect((await lookup.find([111])).size).toBe(0);
    // The wait it was given, not the 750 ms it waits when given none.
    expect(performance.now() - started).toBeLessThan(600);
    expect(onUpdate).not.toHaveBeenCalled();

    reply(answer([OLD_GAME]));
    await settle();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect((await lookup.find([111])).size).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('survives a listener that throws', async () => {
    const fetch = fakeFetch(answer([OLD_GAME]), answer([OLD_GAME]));
    let now = 0;
    const lookup = createArtLookup({
      fetch,
      now: () => now,
      onUpdate() {
        throw new Error('bug');
      },
    });
    await lookup.find([111]);
    now += 25 * 3600_000;
    await lookup.find([111]);
    await settle();
    expect((await lookup.find([111])).size).toBe(1);
  });

  it('keeps art it already had when Steam stops answering', async () => {
    const fetch = fakeFetch(answer([OLD_GAME]), new Error('offline'));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now });
    await lookup.find([111]);
    now += 25 * 3600_000;
    expect((await lookup.find([111])).get(111)?.banner).toEqual(OLD_BANNER);
    await settle();
    expect((await lookup.find([111])).get(111)?.banner).toEqual(OLD_BANNER);
  });

  it('keeps nothing about an app it didn’t ask about', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME, null, 'text', 42]), answer([plain(222, 1800000000)]));
    const lookup = createArtLookup({ fetch, now: () => 0 });
    expect([...(await lookup.find([111])).keys()]).toEqual([111]);
    // App 222 came along unasked: it is asked about when it is wanted, and that answer is the one used.
    expect((await lookup.find([222])).get(222)).toEqual({ banner: { src: `${BASE}/222/header.jpg?t=1800000000` } });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(askedFor(fetch.mock.calls[1] ?? [])).toEqual([222]);
  });

  it('ignores an item whose app id is not a number, even the right digits as text', async () => {
    const fetch = fakeFetch(answer([{ ...OLD_GAME, appid: '111' }]));
    expect((await createArtLookup({ fetch, now: () => 0 }).find([111])).size).toBe(0);
  });

  it('takes an answer without a list of items for a failed request, not for "Steam has nothing"', async () => {
    const warn = vi.fn();
    const listless = () => new Response(JSON.stringify({ response: {} }));
    const fetch = fakeFetch(answer([OLD_GAME]), listless(), listless(), listless(), new Response(JSON.stringify({ response: { store_items: 'none' } })));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, retryMs: 15 * MINUTE, log: { warn } });
    await lookup.find([111]);
    // Each is logged and tried again after the usual time, as any failure is.
    for (const [wait, asked] of [
      [DAY, 2],
      [15 * MINUTE - 1, 2],
      [1, 3],
      [15 * MINUTE, 4],
      [15 * MINUTE, 5],
    ] as const) {
      now += wait;
      await lookup.find([111]);
      await settle();
      expect(fetch).toHaveBeenCalledTimes(asked);
    }
    expect(warn).toHaveBeenCalledTimes(4);
    expect(warn.mock.calls[0]?.[0]).toBe("History page: couldn't look up game art on Steam (Steam answered without store_items)");
    // However many there are in a row, what was known is kept.
    expect((await lookup.find([111])).get(111)?.banner).toEqual(OLD_BANNER);
  });

  it('gives up after the timeout', async () => {
    const warn = vi.fn();
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    // A wait far longer than the timeout: when find answers soon, it is because the request was given up.
    const lookup = createArtLookup({ fetch, timeoutMs: 20, waitMs: 3_000, log: { warn } });
    const started = performance.now();
    expect((await lookup.find([111])).size).toBe(0);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/^History page: couldn't look up game art on Steam \(.*timeout.*\)$/i);
  });

  it('survives a logger that throws, and asks for nothing when given nothing', async () => {
    const fetch = fakeFetch(new Error('offline'));
    const lookup = createArtLookup({
      fetch,
      log: {
        warn() {
          throw new Error('disk full');
        },
      },
    });
    expect((await lookup.find([])).size).toBe(0);
    expect((await lookup.find([0, -1, 1.5, Number.NaN])).size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect((await lookup.find([111])).size).toBe(0);
  });
});

describe('createArtLookup: many apps', () => {
  const ids = Array.from({ length: 450 }, (_, index) => 1000 + index);
  const [first, second, third] = [ids.slice(0, 200), ids.slice(200, 400), ids.slice(400)];
  const bannerOf = (found: Map<number, SteamInfo>, id: number) => found.get(id)?.banner?.src.split('?t=')[1];

  it('asks about at most 200 apps in one request, each app in exactly one', async () => {
    const fetch = steam();
    const found = await createArtLookup({ fetch }).find(ids);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls.map((call) => askedFor(call))).toEqual([first, second, third]);
    expect(found.size).toBe(450);
    // Short enough for Steam, which refuses an address of about 8,200 characters.
    for (const call of fetch.mock.calls) expect(String(call[0]).length).toBeLessThan(7_000);
  });

  it('sends exactly 200 apps as one request and 201 as two', async () => {
    const one = steam();
    await createArtLookup({ fetch: one }).find(ids.slice(0, 200));
    expect(one.mock.calls.map((call) => askedFor(call).length)).toEqual([200]);
    const two = steam();
    await createArtLookup({ fetch: two }).find(ids.slice(0, 201));
    expect(two.mock.calls.map((call) => askedFor(call).length)).toEqual([200, 1]);
  });

  it('keeps the requests apart: one that fails does not disturb the others', async () => {
    const warn = vi.fn();
    const fetch = steam({ fails: (asked) => asked.includes(1200) });
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, retryMs: 15 * MINUTE, log: { warn } });

    const found = await lookup.find(ids);
    expect([...found.keys()]).toEqual([...first, ...third]);
    expect(warn).toHaveBeenCalledTimes(1);

    // The apps of the failed request are asked about again after a while, and only they. (A short
    // while: nothing is known about them yet.)
    now += MINUTE / 2 - 1;
    await lookup.find(ids);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    now += 1;
    await lookup.find(ids);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(askedFor(fetch.mock.calls[3] ?? [])).toEqual(second);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps what it knew for the apps of a request that fails, and retries only those', async () => {
    let t = 1700000000;
    let down = false;
    const onUpdate = vi.fn();
    const fetch = steam({ t: () => t, fails: (asked) => down && asked.includes(1200) });
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, retryMs: 15 * MINUTE, onUpdate, log: { warn() {} } });
    expect((await lookup.find(ids)).size).toBe(450);
    expect(onUpdate).not.toHaveBeenCalled();

    // A day later the art is newer, and the second request fails.
    now += DAY;
    t = 1800000000;
    down = true;
    await lookup.find(ids);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const mixed = await lookup.find(ids);
    expect(mixed.size).toBe(450);
    expect([1000, 1199, 1200, 1399, 1400, 1449].map((id) => bannerOf(mixed, id))).toEqual([
      '1800000000',
      '1800000000',
      '1700000000',
      '1700000000',
      '1800000000',
      '1800000000',
    ]);
    expect(fetch).toHaveBeenCalledTimes(6);

    down = false;
    now += 15 * MINUTE;
    await lookup.find(ids);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(7);
    expect(askedFor(fetch.mock.calls[6] ?? [])).toEqual(second);
    expect(bannerOf(await lookup.find(ids), 1200)).toBe('1800000000');
  });

  it('waits for all the requests of apps it has never seen, and shares them with a second caller', async () => {
    const fetch = steam();
    const lookup = createArtLookup({ fetch });
    const [a, b] = await Promise.all([lookup.find(ids), lookup.find([...ids].reverse())]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(a.size).toBe(450);
    expect(b.size).toBe(450);
  });

  /** A fake Steam whose requests are answered when the test says so: `reply(id)` answers the request that starts with that app. */
  function heldSteam() {
    const waiting = new Map<number, () => void>();
    const fetch = vi.fn(
      (url: string | URL | Request, _init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          const asked = askedFor([url]);
          waiting.set(asked[0] ?? 0, () => resolve(answer(asked.map((id) => plain(id)))));
        }),
    );
    return { fetch, reply: (firstId: number) => waiting.get(firstId)?.() };
  }
  const soon = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('waits for every request of apps it has never seen, whichever answers first', async () => {
    const { fetch, reply } = heldSteam();
    const onUpdate = vi.fn();
    const lookup = createArtLookup({ fetch, waitMs: 3_000, onUpdate });
    let done = false;
    const finding = lookup.find(ids).then((found) => {
      done = true;
      return found;
    });
    await soon();
    expect(fetch).toHaveBeenCalledTimes(3);
    // The last request is answered first, then the middle one.
    reply(1400);
    await soon();
    expect(done).toBe(false);
    reply(1200);
    await soon();
    expect(done).toBe(false);
    reply(1000);
    expect((await finding).size).toBe(450);
    await soon();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('answers with what each request has brought so far, and says the answer is in when the last one is back', async () => {
    const { fetch, reply } = heldSteam();
    const onUpdate = vi.fn();
    const lookup = createArtLookup({ fetch, waitMs: 10, onUpdate });
    expect((await lookup.find(ids)).size).toBe(0);
    reply(1400);
    await soon();
    expect(onUpdate).not.toHaveBeenCalled();
    // The apps of the request that is back are known; the others are still waited for, and still unknown.
    expect([...(await lookup.find(ids)).keys()]).toEqual(third);
    reply(1000);
    await soon();
    expect(onUpdate).not.toHaveBeenCalled();
    reply(1200);
    await soon();
    // Once for each of the two calls that answered before everything was in.
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect((await lookup.find(ids)).size).toBe(450);
    await soon();
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('createArtLookup: more apps than it keeps', () => {
  // The lookup keeps 500 entries before it drops expired ones.
  const all = Array.from({ length: 620 }, (_, index) => 1000 + index);

  /** A fake Steam that answers at once, until `hold()`: from then on a request waits until it is released, or for good. */
  function steamThatCanStall() {
    const held: (() => void)[] = [];
    let stalled = false;
    const fetch = vi.fn(
      (url: string | URL | Request, _init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          const reply = () => resolve(answer(askedFor([url]).map((id) => plain(id))));
          if (stalled) held.push(reply);
          else reply();
        }),
    );
    return { fetch, hold: () => (stalled = true), release: (index: number) => held[index]?.() };
  }

  it('keeps every app while its answer is fresh, however many there are', async () => {
    const { fetch } = steamThatCanStall();
    const lookup = createArtLookup({ fetch, now: () => 0 });
    expect((await lookup.find(all)).size).toBe(620);
    expect((await lookup.find(all)).size).toBe(620);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('drops the expired apps nobody asks about any more, and only those', async () => {
    const { fetch, hold } = steamThatCanStall();
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, waitMs: 20 });
    await lookup.find(all);
    now += DAY;
    // Ten are asked about again; the other 610 have expired.
    await lookup.find(all.slice(0, 10));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(5);

    // Steam is silent from here on, so what is still kept is all there is: the ten.
    hold();
    expect([...(await lookup.find(all)).keys()]).toEqual(all.slice(0, 10));
    // The 610 are asked about as if for the first time; the ten are not asked about again.
    expect(fetch.mock.calls.slice(5).map((call) => askedFor(call))).toEqual([all.slice(10, 210), all.slice(210, 410), all.slice(410, 610), all.slice(610)]);
  });

  it('keeps an expired app nobody asked about while it is under its limit', async () => {
    const { fetch, hold } = steamThatCanStall();
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, waitMs: 20 });
    await lookup.find([1, 2]);
    now += DAY;
    await lookup.find([1]);
    await settle();
    // App 2 expired and was not asked about. Its old answer is still used while it is asked about again.
    hold();
    expect([...(await lookup.find([2])).keys()]).toEqual([2]);
  });

  it('never drops an app that is being asked about', async () => {
    const { fetch, hold, release } = steamThatCanStall();
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, keepMs: DAY, waitMs: 20 });
    await lookup.find(all);
    now += DAY;
    hold();
    // All four requests are under way; the old answers are used meanwhile.
    expect((await lookup.find(all)).size).toBe(620);
    expect(fetch).toHaveBeenCalledTimes(8);
    // The first one is back. Everything else has expired, but is still being asked about.
    release(0);
    await settle();
    expect((await lookup.find(all)).size).toBe(620);
    expect(fetch).toHaveBeenCalledTimes(8);
  });
});

describe('createArtLookup: an answer that leaves an app out', () => {
  /** A lookup with a clock, and a way to let it ask again and wait for the answer. */
  function watch(...replies: (Response | Error)[]) {
    const fetch = fakeFetch(...replies);
    const clock = { now: 0 };
    const lookup = createArtLookup({ fetch, now: () => clock.now, keepMs: DAY, retryMs: 15 * MINUTE, log: { warn() {} } });
    /** What is known `ms` later, once any request that started then has finished. */
    const later = async (ms: number) => {
      clock.now += ms;
      await lookup.find([111]);
      await settle();
      return (await lookup.find([111])).get(111);
    };
    return { fetch, later };
  }
  const NEWER = { banner: { src: `${BASE}/111/header.jpg?t=1800000000` } };

  it('keeps what it knew, and asks again soon rather than a day later', async () => {
    const { fetch, later } = watch(answer([OLD_GAME]), answer([]), answer([OLD_GAME]));
    expect((await later(0))?.banner).toEqual(OLD_BANNER);

    // A day later the answer has nothing for the app.
    expect((await later(DAY))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((await later(15 * MINUTE - 1))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((await later(1))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('loses nothing when Steam has nothing for a while and then answers again', async () => {
    // Two answers with nothing, a quarter of an hour apart: the store was out of sorts, the game is still there.
    const { fetch, later } = watch(answer([OLD_GAME]), answer([]), answer([]), answer([plain(111, 1800000000)]));
    await later(0);
    expect((await later(DAY))?.banner).toEqual(OLD_BANNER);
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(3);
    // Asked again half an hour later, not a day later: by then Steam is fine.
    expect((await later(30 * MINUTE - 1))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(await later(1)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['is missing from the answers', []],
    ['has nothing usable in them', [item(111, { asset_url_format: 'steam/apps/111/${FILENAME}' })]],
    ['is answered as unavailable', [{ item_type: 0, id: 111, success: 15, visible: false, appid: 0 }]],
  ])('goes on asking when the app %s, after twice as long each time, and forgets it once that wait would be a day', async (_, items) => {
    const { fetch, later } = watch(answer([OLD_GAME]), ...Array.from({ length: 9 }, () => answer(items)));
    await later(0);
    expect(await later(DAY)).toBeDefined();
    let asked = 2;
    for (const wait of [15, 30, 60, 120, 240, 480]) {
      expect(await later(wait * MINUTE - 1)).toBeDefined();
      expect(fetch).toHaveBeenCalledTimes(asked);
      expect(await later(1)).toBeDefined();
      asked += 1;
      expect(fetch).toHaveBeenCalledTimes(asked);
    }
    // Sixteen hours on, the eighth answer in a row has nothing. The next wait would be longer than
    // the day an answer is kept for anyway, so Steam is believed.
    expect(await later(960 * MINUTE - 1)).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(8);
    expect(await later(1)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(9);

    // Now it is a game Steam has nothing for: asked about once a day, like any other.
    expect(await later(DAY - 1)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(9);
    expect(await later(1)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(10);
  });

  it('takes the new answer when the app is back, and is as patient with the next gap', async () => {
    const { fetch, later } = watch(answer([OLD_GAME]), answer([]), answer([]), answer([plain(111, 1800000000)]), answer([]), answer([]));
    await later(0);
    expect((await later(DAY))?.banner).toEqual(OLD_BANNER);
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect(await later(30 * MINUTE)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(4);

    // Kept for a day again, not asked about after the retry time.
    expect(await later(30 * MINUTE)).toEqual(NEWER);
    expect(await later(DAY - 30 * MINUTE - 1)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(4);
    // The next gap is counted from the start: asked about again after the retry time, not twice or four times that.
    expect(await later(1)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(await later(15 * MINUTE - 1)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(await later(1)).toEqual(NEWER);
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('does not count a request that failed as an answer without the app', async () => {
    const { fetch, later } = watch(answer([OLD_GAME]), answer([]), new Error('offline'), answer([], 503), answer([]), answer([]));
    await later(0);
    expect((await later(DAY))?.banner).toEqual(OLD_BANNER);
    // Two failures: they say nothing about the app, and each is retried after the usual time.
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(4);
    // The next answer without it is the second, not the fourth: the wait after it is half an hour.
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect((await later(30 * MINUTE - 1))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect((await later(1))?.banner).toEqual(OLD_BANNER);
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('does not count a failure before the first gap either', async () => {
    const { later } = watch(answer([OLD_GAME]), new Error('offline'), answer([]), answer([OLD_GAME]));
    await later(0);
    expect((await later(DAY))?.banner).toEqual(OLD_BANNER);
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
    expect((await later(15 * MINUTE))?.banner).toEqual(OLD_BANNER);
  });

  it('only doubts an answer with nothing at all: one with fewer parts replaces what was known', async () => {
    const wordsOnly = item(777, undefined, { basic_info: { short_description: 'Only words now.' } });
    const fetch = fakeFetch(answer([FULL_GAME]), answer([wordsOnly]));
    const clock = { now: NOW };
    const lookup = createArtLookup({ fetch, now: () => clock.now, keepMs: DAY });
    expect((await lookup.find([777])).get(777)).toEqual(FULL);

    clock.now += DAY;
    await lookup.find([777]);
    await settle();
    expect((await lookup.find([777])).get(777)).toEqual({ description: 'Only words now.' });
  });

  it('treats each app of an answer on its own', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME]), answer([NEW_GAME]), answer([]));
    const clock = { now: 0 };
    const lookup = createArtLookup({ fetch, now: () => clock.now, keepMs: DAY, retryMs: 15 * MINUTE });
    await lookup.find([111, 222]);
    clock.now += DAY;
    await lookup.find([111, 222]);
    await settle();
    expect([...(await lookup.find([111, 222])).keys()]).toEqual([111, 222]);

    // Only the app that was left out is asked about again after the retry time.
    clock.now += 15 * MINUTE;
    await lookup.find([111, 222]);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(askedFor(fetch.mock.calls[2] ?? [])).toEqual([111]);
    expect([...(await lookup.find([111, 222])).keys()]).toEqual([111, 222]);
  });
});

describe('withArt', () => {
  const sessions: SessionRow[] = [
    { date: '2030-11-02', status: 'Played', games: ['Paper Kites', 'Glass Harbor', 'Owl Post'], planned: [] },
    { date: '2030-11-09', status: 'Played', games: ['Rope Bridge', 'Rope Bridge Classic'], planned: [] },
    { date: '2031-01-04', status: 'Played', games: ['Duck Game'], planned: [] },
    { date: '2031-01-11', status: 'Played', games: ['Tiny Tanks', 'Mole Patrol'], planned: [] },
  ];
  const games: GameInfo[] = [
    { name: 'Duck Game', link: 'https://store.steampowered.com/app/111/', tags: [] },
    { name: 'Tiny Tanks', link: 'https://store.steampowered.com/app/222/Tiny_Tanks/', tags: [] },
    { name: 'Mole Patrol', link: 'https://example.org/mole-patrol', tags: [] },
    // Not played lately, with everything Steam can have.
    { name: 'Paper Kites', link: 'https://store.steampowered.com/app/777/', tags: [] },
    // A Steam game Steam has nothing for, and a game with no link at all.
    { name: 'Glass Harbor', link: 'https://store.steampowered.com/app/333/', tags: [] },
    { name: 'Owl Post', tags: [] },
    // Two rows of the record that link the same store page.
    { name: 'Rope Bridge', link: 'https://store.steampowered.com/app/888/', tags: [] },
    { name: 'Rope Bridge Classic', link: 'https://store.steampowered.com/app/888/Rope_Bridge/', tags: [] },
    // Never played: it is not one of the record's games.
    { name: 'Never Played', link: 'https://store.steampowered.com/app/999/', tags: [] },
  ];
  const data: HistoryData = buildHistory({ title: 'Test', now: new Date('2031-01-12T12:00:00Z'), today: '2031-01-12', sessions, games });
  const everything = () => fakeFetch(answer([OLD_GAME, NEW_GAME, FULL_GAME, item(333, undefined), plain(888), plain(999)]));
  const steamOf = (result: HistoryData) => Object.fromEntries(result.games.map((game) => [game.name, game.steam]));

  it('asks about every Steam game of the record, each app once', async () => {
    const fetch = everything();
    await withArt(data, createArtLookup({ fetch, now: () => NOW }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(askedFor(fetch.mock.calls[0] ?? []).sort((a, b) => a - b)).toEqual([111, 222, 333, 777, 888]);

    const asked: number[][] = [];
    await withArt(data, { find: async (ids) => (asked.push([...ids]), new Map()) });
    expect(asked).toHaveLength(1);
    expect([...(asked[0] ?? [])].sort((a, b) => a - b)).toEqual([111, 222, 333, 777, 888]);
  });

  it('adds what Steam has to each of those games', async () => {
    const result = await withArt(data, createArtLookup({ fetch: everything(), now: () => NOW }));
    const steam = steamOf(result);
    expect(steam['Paper Kites']).toEqual(FULL);
    expect(steam['Duck Game']).toEqual({ banner: OLD_BANNER, hero: { src: `${BASE}/111/library_hero.jpg?t=1700000000` } });
    expect(steam['Tiny Tanks']?.banner?.src).toBe(`${BASE}/222/0123456789abcdef0123456789abcdef01234567/header.jpg?t=1790000000`);
    expect(steam['Rope Bridge']).toEqual({ banner: { src: `${BASE}/888/header.jpg?t=1700000000` } });
    expect(steam['Rope Bridge Classic']).toEqual(steam['Rope Bridge']);

    // No link to Steam, no link at all, and a Steam game Steam has nothing for: no `steam` at all.
    for (const name of ['Mole Patrol', 'Owl Post', 'Glass Harbor']) {
      expect(result.games.find((game) => game.name === name)).not.toHaveProperty('steam');
    }
    // Everything else about a game is as it was.
    expect(result.games.map(({ steam: _, ...game }) => game)).toEqual(data.games);
    expect({ ...result, games: [], recent: [] }).toEqual({ ...data, games: [], recent: [] });
  });

  it('adds the banner as the art of the recent sessions’ games', async () => {
    const fetch = everything();
    const result = await withArt(data, createArtLookup({ fetch, now: () => NOW }));
    expect(result.recent.map((session) => session.games.map((game) => [game.name, game.art?.src.split('/apps/')[1]]))).toEqual([
      [
        ['Tiny Tanks', '222/0123456789abcdef0123456789abcdef01234567/header.jpg?t=1790000000'],
        ['Mole Patrol', undefined],
      ],
      [['Duck Game', '111/header.jpg?t=1700000000']],
    ]);
    expect(result.recent[0]?.games[0]?.art).toEqual(result.games.find((game) => game.name === 'Tiny Tanks')?.steam?.banner);
    expect(result.recent[0]?.games[1]).not.toHaveProperty('art');
    expect(result.recent.map(({ games: _, ...session }) => session)).toEqual(data.recent.map(({ games: _, ...session }) => session));
    // The data it was given is left as it was.
    expect(data.recent[0]?.games[0]?.art).toBeUndefined();
    expect(data.games.every((game) => !('steam' in game))).toBe(true);
  });

  it('gives a recent game no art when Steam has words for it but no banner', async () => {
    const wordsOnly = fakeFetch(answer([item(111, undefined, { basic_info: { short_description: 'A made-up game about ducks.' } })]));
    const result = await withArt(data, createArtLookup({ fetch: wordsOnly, now: () => NOW }));
    expect(result.games.find((game) => game.name === 'Duck Game')?.steam).toEqual({ description: 'A made-up game about ducks.' });
    expect(result.recent[1]?.games[0]).toEqual({ name: 'Duck Game', play: 1 });
  });

  it('adds what Steam has for the games even when there is no recent session', async () => {
    // Every session is dated after "today", so none is recent.
    const early = buildHistory({ title: 'Test', now: new Date('2030-01-01T12:00:00Z'), today: '2030-01-01', sessions, games });
    expect(early.recent).toEqual([]);
    const result = await withArt(early, createArtLookup({ fetch: everything(), now: () => NOW }));
    expect(result.recent).toEqual([]);
    expect(result.games.filter((game) => game.steam)).toHaveLength(5);
  });

  it('does not change the data it is given', async () => {
    const frozen = deepFreeze(structuredClone(data));
    const result = await withArt(frozen, createArtLookup({ fetch: everything(), now: () => NOW }));
    expect(result).not.toBe(frozen);
    expect(frozen).toEqual(data);
    // Games with nothing added are the very same objects.
    expect(result.games.find((game) => game.name === 'Owl Post')).toBe(frozen.games.find((game) => game.name === 'Owl Post'));
  });

  it('leaves the data as it is without a lookup, a Steam game, or an answer', async () => {
    expect(await withArt(data, undefined)).toBe(data);
    const noSteam: HistoryData = { ...data, games: data.games.map((game) => ({ ...game, link: 'https://example.org/' })) };
    const fetch = fakeFetch();
    expect(await withArt(noSteam, createArtLookup({ fetch }))).toBe(noSteam);
    expect(fetch).not.toHaveBeenCalled();

    const broken = { find: () => Promise.reject(new Error('bug')) };
    expect(await withArt(data, broken)).toBe(data);
    const throwing = {
      find: () => {
        throw new Error('bug');
      },
    };
    expect(await withArt(data, throwing)).toBe(data);

    // Steam knows none of the games, or cannot be reached.
    expect(await withArt(data, createArtLookup({ fetch: fakeFetch(answer([])), now: () => NOW }))).toBe(data);
    expect(await withArt(data, createArtLookup({ fetch: fakeFetch(new Error('offline')), log: { warn() {} } }))).toBe(data);
    expect(await withArt(data, { find: async () => new Map() })).toBe(data);
  });
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}
