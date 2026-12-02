import { describe, expect, it, vi } from 'vitest';
import { ART_ORIGIN, artFromItem, createArtLookup, steamAppId, withArt } from './art.ts';
import { buildHistory } from './stats.ts';
import type { GameInfo, HistoryData, SessionRow } from './types.ts';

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

describe('artFromItem', () => {
  it('uses the header, at twice the size too when there is one', () => {
    expect(artFromItem(OLD_GAME, 111)).toEqual({ src: `${BASE}/111/header.jpg?t=1700000000` });
    expect(artFromItem(NEW_GAME, 222)).toEqual({
      src: `${BASE}/222/0123456789abcdef0123456789abcdef01234567/header.jpg?t=1790000000`,
      src2x: `${BASE}/222/0123456789abcdef0123456789abcdef01234567/header_2x.jpg?t=1790000000`,
    });
  });

  it('falls back to the main capsule', () => {
    const capsuleOnly = item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', main_capsule: 'capsule_616x353.jpg' });
    expect(artFromItem(capsuleOnly, 5)).toEqual({ src: `${BASE}/5/capsule_616x353.jpg` });
  });

  it('has nothing for an item without usable assets', () => {
    expect(artFromItem(null, 5)).toBeUndefined();
    expect(artFromItem('header.jpg', 5)).toBeUndefined();
    expect(artFromItem(item(5, undefined), 5)).toBeUndefined();
    expect(artFromItem(item(5, { asset_url_format: 'steam/apps/5/${FILENAME}' }), 5)).toBeUndefined();
    expect(artFromItem(item(5, { asset_url_format: 'steam/apps/5/${FILENAME}', header: 42 }), 5)).toBeUndefined();
  });

  it('only ever addresses the app’s own folder on Steam’s image server', () => {
    const format = 'steam/apps/5/${FILENAME}';
    const bad = [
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
    ];
    for (const header of bad) expect(artFromItem(item(5, { asset_url_format: format, header }), 5)).toBeUndefined();

    // Another app's folder, another server, or a format that isn't Steam's.
    for (const asset_url_format of [
      'steam/apps/6/${FILENAME}',
      'https://example.org/${FILENAME}',
      'steam/apps/5/${FILENAME}?t=1&x=2',
      'steam/apps/5/../6/${FILENAME}',
      'steam/apps/5/${FILENAME}/..',
    ]) {
      expect(artFromItem(item(5, { asset_url_format, header: 'header.jpg' }), 5)).toBeUndefined();
    }
  });
});

describe('createArtLookup', () => {
  it('asks Steam once for every app, and keeps the answer', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME]));
    let now = 1_000;
    const lookup = createArtLookup({ fetch, now: () => now });

    const found = await lookup.find([111, 222, 111]);
    expect([...found.keys()].sort()).toEqual([111, 222]);
    expect(found.get(111)?.src).toBe(`${BASE}/111/header.jpg?t=1700000000`);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(askedFor(fetch.mock.calls[0] ?? [])).toEqual([111, 222]);
    expect(String(fetch.mock.calls[0]?.[0])).toMatch(/^https:\/\/api\.steampowered\.com\/IStoreBrowseService\/GetItems\/v1\/\?input_json=/);

    now += 3600_000;
    expect((await lookup.find([222])).get(222)).toEqual(found.get(222));
    expect(fetch).toHaveBeenCalledTimes(1);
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
    const fetch = fakeFetch(answer([item(333, undefined), { id: 444, success: 9 }]));
    const lookup = createArtLookup({ fetch, now: () => 0 });
    expect((await lookup.find([333, 444])).size).toBe(0);
    expect((await lookup.find([333, 444])).size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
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
    expect(String(warn.mock.calls[0]?.[0])).toContain('offline');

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

  it('answers from what it knows while it asks again, and says when the answer is in', async () => {
    const onUpdate = vi.fn();
    const newer = item(111, { asset_url_format: 'steam/apps/111/${FILENAME}?t=1800000000', header: 'header.jpg' });
    const fetch = fakeFetch(answer([OLD_GAME]), answer([newer]));
    let now = 0;
    const lookup = createArtLookup({ fetch, now: () => now, onUpdate });

    expect((await lookup.find([111])).get(111)?.src).toContain('?t=1700000000');
    expect(onUpdate).not.toHaveBeenCalled(); // it waited for the first answer

    now += 25 * 3600_000;
    expect((await lookup.find([111])).get(111)?.src).toContain('?t=1700000000');
    // Asked once, however often the page asks meanwhile.
    expect((await lookup.find([111])).get(111)?.src).toContain('?t=1700000000');
    expect(fetch).toHaveBeenCalledTimes(2);
    await settle();
    expect(onUpdate).toHaveBeenCalled();
    expect((await lookup.find([111])).get(111)?.src).toContain('?t=1800000000');
  });

  it("doesn't hold the page up while Steam is slow", async () => {
    const onUpdate = vi.fn();
    let reply: (response: Response) => void = () => {};
    const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) => new Promise<Response>((resolve) => (reply = resolve)));
    const lookup = createArtLookup({ fetch, waitMs: 20, onUpdate });

    const started = performance.now();
    expect((await lookup.find([111])).size).toBe(0);
    expect(performance.now() - started).toBeLessThan(1_000);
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
    expect((await lookup.find([111])).get(111)?.src).toBe(`${BASE}/111/header.jpg?t=1700000000`);
  });

  it('ignores items it didn’t ask for and answers that aren’t Steam’s', async () => {
    const fetch = fakeFetch(answer([NEW_GAME, { appid: '111', assets: {} }, null]), new Response(JSON.stringify({ response: {} })));
    const lookup = createArtLookup({ fetch, now: () => 0, log: { warn() {} } });
    expect([...(await lookup.find([111])).keys()]).toEqual([]);
    expect((await lookup.find([555])).size).toBe(0);
  });

  it('gives up after the timeout', async () => {
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const lookup = createArtLookup({ fetch, timeoutMs: 20, log: { warn() {} } });
    expect((await lookup.find([111])).size).toBe(0);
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

describe('withArt', () => {
  const sessions: SessionRow[] = [
    { date: '2031-01-04', status: 'Played', games: ['Duck Game'], planned: [] },
    { date: '2031-01-11', status: 'Played', games: ['Tiny Tanks', 'Mole Patrol'], planned: [] },
  ];
  const games: GameInfo[] = [
    { name: 'Duck Game', link: 'https://store.steampowered.com/app/111/', tags: [] },
    { name: 'Tiny Tanks', link: 'https://store.steampowered.com/app/222/Tiny_Tanks/', tags: [] },
    { name: 'Mole Patrol', link: 'https://example.org/mole-patrol', tags: [] },
  ];
  const data: HistoryData = buildHistory({ title: 'Test', now: new Date('2031-01-12T12:00:00Z'), today: '2031-01-12', sessions, games });

  it('adds the art of the recent sessions’ Steam games', async () => {
    const fetch = fakeFetch(answer([OLD_GAME, NEW_GAME]));
    const result = await withArt(data, createArtLookup({ fetch }));
    expect(askedFor(fetch.mock.calls[0] ?? []).sort()).toEqual([111, 222]);
    expect(result.recent.map((session) => session.games.map((game) => [game.name, game.art?.src.split('/apps/')[1]]))).toEqual([
      [
        ['Tiny Tanks', '222/0123456789abcdef0123456789abcdef01234567/header.jpg?t=1790000000'],
        ['Mole Patrol', undefined],
      ],
      [['Duck Game', '111/header.jpg?t=1700000000']],
    ]);
    // The data it was given is left as it was.
    expect(data.recent[0]?.games[0]?.art).toBeUndefined();
  });

  it('leaves the data as it is without a lookup, a Steam game, or an answer', async () => {
    expect(await withArt(data, undefined)).toBe(data);
    const noSteam: HistoryData = { ...data, games: data.games.map((game) => ({ ...game, link: 'https://example.org/' })) };
    const fetch = fakeFetch();
    expect(await withArt(noSteam, createArtLookup({ fetch }))).toBe(noSteam);
    expect(fetch).not.toHaveBeenCalled();

    const broken = { find: () => Promise.reject(new Error('bug')) };
    expect(await withArt(data, broken)).toBe(data);
  });
});
