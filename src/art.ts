// What Steam's store has for the record's games, from its public store API (no key needed): three
// pictures (the banner with the game's logo, the box art and a wide hero), the short description and
// the release year, for every game whose games.csv link is a Steam store page. Any other game, or a
// Steam game when Steam doesn't answer, gets none of it: the page draws its own stand-ins and has no
// description.
//
// The image addresses are looked up rather than guessed: Steam keeps a newer game's images under a
// hashed folder (…/apps/<id>/<hash>/header.jpg), so the plain address only works for older games.
// What Steam answers is never trusted as an address: only file names of plain letters, digits,
// "_", "-" and "/", and of no great length, are put together into an https address on Steam's
// image server (ART_ORIGIN), the one image source the page's Content Security Policy allows besides
// itself. Steam's text is plain text and is only ever shown as text.
//
// Answers are kept for a day (and used past that while a fresh one is fetched), failures are retried
// after a while, and the page never waits on Steam for more than a moment: a game whose art isn't
// known yet gets its stand-in, and its art shows from the next load once Steam has answered. What
// is known about a game is not given up for one answer that has nothing for it: only when Steam has
// had nothing for it for a day or so.
import type { GameArt, HistoryData, SteamInfo } from './types.ts';

/** Where the images are loaded from: added to the page's img-src. */
export const ART_ORIGIN = 'https://shared.akamai.steamstatic.com';

const ART_BASE = `${ART_ORIGIN}/store_item_assets/`;
const ITEMS_API = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';

/** A Steam store page: https://store.steampowered.com/app/1097770/ or …/app/1097770/Aeolis_Tournament/. */
const STORE_PAGE = /^https?:\/\/store\.steampowered\.com\/app\/(\d{1,10})(?:[/?#]|$)/i;

/** A file name as Steam gives it: "header.jpg" or "9efd4e19…/header.jpg". */
const ASSET_FILE = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:jpg|jpeg|png)$/;

/** The longest file name taken, in characters: Steam's own are a 40-character folder and a short name. */
const MAX_FILE = 200;

/** Steam's address pattern for one game's files: "steam/apps/5367360/${FILENAME}?t=1792440452". */
const ASSET_FORMAT = /^steam\/apps\/(\d{1,10})\/\$\{FILENAME\}(\?t=\d{1,12})?$/;

/** The Steam app id of a store page link, or undefined when the link isn't one. */
export function steamAppId(link: string | undefined): number | undefined {
  const match = typeof link === 'string' ? STORE_PAGE.exec(link.trim()) : null;
  const id = match ? Number(match[1]) : Number.NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** Characters a description is shown without: zero-width space and byte-order mark. */
const INVISIBLE = /[\u200B\uFEFF]/g;
/** Line breaks and every other control character: each run becomes one space. */
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g;
/** Longest description kept, in characters: Steam's own are at most 300. */
const MAX_DESCRIPTION = 400;

/**
 * What the page can use of one item of a GetItems answer, or undefined when that is nothing: only
 * the parts that check out. Only the item's own folder on Steam's image server is ever addressed,
 * and the description stays the text it is (nothing in it is decoded or taken for markup).
 * `nowMs` is the time a release date is compared with.
 */
export function steamFromItem(item: unknown, appId: number, nowMs: number): SteamInfo | undefined {
  if (typeof item !== 'object' || item === null) return undefined;
  const { assets, assets_without_overrides: plain, basic_info: basic, release } = item as {
    assets?: unknown;
    assets_without_overrides?: unknown;
    basic_info?: unknown;
    release?: unknown;
  };
  // The header carries the game's logo. While a promotion replaces it (the same banner with a sale
  // or an update printed across it), the normal one is still listed "without overrides". A game
  // without a header still has its main capsule.
  const banner =
    picture(plain, appId, 'header', 'header_2x') ??
    picture(assets, appId, 'header', 'header_2x') ??
    picture(assets, appId, 'main_capsule', 'main_capsule_2x');
  const portrait = picture(assets, appId, 'library_capsule', 'library_capsule_2x');
  // No double size: that file weighs up to 2 MB.
  const hero = picture(assets, appId, 'library_hero');
  const text = description(typeof basic === 'object' && basic !== null ? (basic as { short_description?: unknown }).short_description : undefined);
  const released = releaseYear(release, nowMs);

  const info: SteamInfo = {
    ...(banner && { banner }),
    ...(portrait && { portrait }),
    ...(hero && { hero }),
    ...(text !== undefined && { description: text }),
    ...(released !== undefined && { released }),
  };
  return Object.keys(info).length > 0 ? info : undefined;
}

/** One picture out of an assets object of a GetItems item; undefined unless both its folder and its file name check out. */
function picture(files: unknown, appId: number, one: string, two?: string): GameArt | undefined {
  if (typeof files !== 'object' || files === null) return undefined;
  const names = files as Record<string, unknown>;
  const format = typeof names.asset_url_format === 'string' ? ASSET_FORMAT.exec(names.asset_url_format) : null;
  if (!format || Number(format[1]) !== appId) return undefined;
  const version = format[2] ?? '';

  const address = (key: string): string | undefined => {
    const file = names[key];
    // The length first: the pattern needn't read a name of any size (megabytes of folders would overflow it).
    if (typeof file !== 'string' || file.length > MAX_FILE || !ASSET_FILE.test(file)) return undefined;
    return `${ART_BASE}steam/apps/${appId}/${file}${version}`;
  };
  const src = address(one);
  if (!src) return undefined;
  const src2x = two === undefined ? undefined : address(two);
  // Steam lists some pictures as their own double size: that is no sharper, so it is left out.
  return { src, ...(src2x && src2x !== src && { src2x }) };
}

/** Steam's short description on one line, or undefined when there is none. Text in, text out: nothing is decoded or stripped as markup. */
function description(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.replace(INVISIBLE, '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  if (text === '') return undefined;
  if (text.length <= MAX_DESCRIPTION) return text;
  // Cut in front of a character that takes two code units (an emoji), never through it.
  const cut = text.slice(0, MAX_DESCRIPTION - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut.trimEnd()}…`;
}

/** A Steam date (Unix seconds) that can be used: a whole number of seconds after 1970 and not after now. 0 is Steam's "unknown". */
function pastDate(seconds: unknown, nowMs: number): number | undefined {
  return typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds > 0 && seconds * 1000 <= nowMs ? seconds : undefined;
}

/**
 * The year a game first came out, when it is out: the earlier of its original release and its release
 * on Steam (an older game that came to Steam later would otherwise show the year it arrived there).
 * The start of early access is not used: the year is that of the finished game, as on Steam's own page.
 */
function releaseYear(release: unknown, nowMs: number): number | undefined {
  if (typeof release !== 'object' || release === null) return undefined;
  const { steam_release_date: onSteam, original_release_date: original, is_coming_soon: soon } = release as {
    steam_release_date?: unknown;
    original_release_date?: unknown;
    is_coming_soon?: unknown;
  };
  // A game that is not out yet has no date, or a placeholder.
  if (soon === true) return undefined;
  const dates = [pastDate(onSteam, nowMs), pastDate(original, nowMs)].filter((date) => date !== undefined);
  if (dates.length === 0) return undefined;
  const year = new Date(Math.min(...dates) * 1000).getUTCFullYear();
  return year >= 1970 && year <= 2100 ? year : undefined;
}

export interface ArtLookup {
  /**
   * What is known for these apps, by app id. Never rejects; apps Steam has nothing usable for are
   * left out. Apps not asked about lately are looked up in the background: the call waits a moment
   * (`waitMs`) only for apps it has never seen, so a slow Steam never holds up the page for long.
   */
  find(appIds: readonly number[]): Promise<Map<number, SteamInfo>>;
}

export interface ArtLookupOptions {
  fetch?: typeof fetch;
  /** Milliseconds since the epoch. */
  now?: () => number;
  /** The longest Steam is waited for, in the background. */
  timeoutMs?: number;
  /** The longest find() waits for apps it has never seen before answering without their art. */
  waitMs?: number;
  /** How long an answer is kept before it is asked for again (the old one is used meanwhile). */
  keepMs?: number;
  /**
   * How long after a failed lookup Steam is asked again (sooner at first for apps it has never answered
   * about), and how long after an answer that had nothing for an app something is known about (longer
   * each time that happens again).
   */
  retryMs?: number;
  /** Called when a lookup that find() didn't wait for has finished, whether or not it brought anything new. */
  onUpdate?: () => void;
  log?: { warn(message: string, err?: unknown): void };
}

interface Kept {
  info?: SteamInfo;
  /** When to ask Steam again. */
  until: number;
  /** How many answers in a row have had nothing for this app although something is known about it (`info` is then what was known before them). */
  missed?: number;
  /** How many requests about this app have failed, while Steam has never answered one. */
  failed?: number;
}

/** Most entries kept before expired ones are dropped (every Steam game of the record is asked about; the record has about a hundred). */
const MAX_KEPT = 500;

/** Most apps asked about in one request. Steam refuses an address longer than about 8,200 characters: 200 ids stay well under it. */
const BATCH = 200;

/** How long after a failed lookup Steam is asked again about an app it has never answered about; twice as long after each further failure, up to `retryMs`. */
const FIRST_RETRY_MS = 30_000;

export function createArtLookup(options: ArtLookupOptions = {}): ArtLookup {
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const waitMs = options.waitMs ?? 750;
  const keepMs = options.keepMs ?? 24 * 3600_000;
  const retryMs = options.retryMs ?? 15 * 60_000;
  const kept = new Map<number, Kept>();
  /** The lookup under way for each app being asked about. */
  const asking = new Map<number, Promise<void>>();

  // Neither a logger nor a listener that throws may take the lookup with it.
  const safely = (call: () => void): void => {
    try {
      call();
    } catch {
      // Nothing left to report it to.
    }
  };

  async function ask(appIds: readonly number[]): Promise<Map<number, SteamInfo | undefined>> {
    const input = {
      ids: appIds.map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'US' },
      data_request: {
        include_assets: true,
        include_assets_without_overrides: true, // the normal banner while a promotion replaces it
        include_basic_info: true, // short_description
        include_release: true, // steam_release_date, original_release_date
      },
    };
    const url = `${ITEMS_API}?input_json=${encodeURIComponent(JSON.stringify(input))}`;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Steam answered HTTP ${response.status}`);
    const body: unknown = await response.json();
    const items = (body as { response?: { store_items?: unknown } } | null)?.response?.store_items;
    if (!Array.isArray(items)) throw new Error('Steam answered without store_items');
    const found = new Map<number, SteamInfo | undefined>(appIds.map((id) => [id, undefined]));
    const at = now();
    for (const item of items) {
      const id = (item as { appid?: unknown } | null)?.appid;
      if (typeof id === 'number' && found.has(id)) found.set(id, steamFromItem(item, id, at));
    }
    return found;
  }

  /** Asks Steam about these apps and keeps the answer. Never rejects. */
  async function refresh(appIds: readonly number[]): Promise<void> {
    try {
      const answers = await ask(appIds);
      const at = now();
      for (const [id, info] of answers) {
        const before = kept.get(id);
        const missed = (before?.missed ?? 0) + 1;
        // How long an answer with nothing is doubted: retryMs the first time, then twice as long each time.
        const doubt = retryMs * 2 ** (missed - 1);
        if (info) kept.set(id, { info, until: at + keepMs });
        // One request names every game, so short or odd answers must not blank them all, least of all
        // for a day: an app that had something keeps it and is asked about again soon, then less and
        // less often. Once the next wait would be as long as an answer is kept anyway (after a day or
        // so of nothing), Steam is believed.
        else if (before?.info && doubt < keepMs) kept.set(id, { info: before.info, until: at + doubt, missed });
        else kept.set(id, { until: at + keepMs });
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      safely(() => options.log?.warn(`History page: couldn't look up game art on Steam (${reason})`));
      // Keep whatever was known before, and ask again later rather than on every request. Sooner for
      // an app Steam has never answered about: there is nothing to show for it meanwhile, and the
      // site may just have started before its network did.
      const at = now();
      for (const id of appIds) {
        const before = kept.get(id);
        if (before && before.failed === undefined) {
          kept.set(id, { ...before, until: at + retryMs });
        } else {
          const failed = (before?.failed ?? 0) + 1;
          kept.set(id, { until: at + Math.min(retryMs, FIRST_RETRY_MS * 2 ** (failed - 1)), failed });
        }
      }
    }
    for (const id of appIds) asking.delete(id);
    prune(now());
  }

  function prune(at: number): void {
    if (kept.size <= MAX_KEPT) return;
    for (const [id, entry] of kept) if (entry.until <= at && !asking.has(id)) kept.delete(id);
  }

  return {
    async find(appIds) {
      const ids = [...new Set(appIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
      const at = now();
      const due = ids.filter((id) => !asking.has(id) && (kept.get(id)?.until ?? 0) <= at);
      // A request each for every BATCH apps, side by side: each succeeds or fails on its own.
      for (let start = 0; start < due.length; start += BATCH) {
        const batch = due.slice(start, start + BATCH);
        const lookup = refresh(batch);
        for (const id of batch) asking.set(id, lookup);
      }

      // Apps never seen before are worth a short wait; the others are answered from what is known.
      const unseen = [...new Set(ids.filter((id) => !kept.has(id)).flatMap((id) => asking.get(id) ?? []))];
      if (unseen.length > 0) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, waitMs);
        });
        await Promise.race([Promise.all(unseen), late]);
        clearTimeout(timer);
      }
      // A lookup still under way changes what the next answer says.
      const pending = [...new Set(ids.flatMap((id) => asking.get(id) ?? []))];
      if (pending.length > 0) {
        void Promise.all(pending).then(() => {
          if (options.onUpdate) safely(options.onUpdate);
        });
      }

      const found = new Map<number, SteamInfo>();
      for (const id of ids) {
        const info = kept.get(id)?.info;
        if (info) found.set(id, info);
      }
      return found;
    },
  };
}

/**
 * The page data with what Steam has for its games: `steam` on each game it knows, and the banner as
 * the art of the recent sessions' games. Never fails.
 */
export async function withArt(data: HistoryData, lookup: ArtLookup | undefined): Promise<HistoryData> {
  if (!lookup) return data;
  const appOf = new Map<string, number>();
  for (const game of data.games) {
    const id = steamAppId(game.link);
    if (id !== undefined) appOf.set(game.name, id);
  }
  if (appOf.size === 0) return data;

  let found: Map<number, SteamInfo>;
  try {
    // Every Steam game of the record in one call, each app once.
    found = await lookup.find([...new Set(appOf.values())]);
  } catch {
    return data;
  }
  if (found.size === 0) return data;

  const steamOf = (name: string): SteamInfo | undefined => {
    const id = appOf.get(name);
    return id === undefined ? undefined : found.get(id);
  };
  return {
    ...data,
    games: data.games.map((game) => {
      const steam = steamOf(game.name);
      return steam ? { ...game, steam } : game;
    }),
    recent: data.recent.map((session) => ({
      ...session,
      games: session.games.map((game) => {
        const art = steamOf(game.name)?.banner;
        return art ? { ...game, art } : game;
      }),
    })),
  };
}
