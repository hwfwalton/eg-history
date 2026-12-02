// Box art for the games of the last sessions, from Steam's public store API (no key needed). A game
// whose games.csv link is a Steam store page gets its "header" image (the 460×215 capsule with the
// game's logo on it); any other game, or a Steam game when Steam doesn't answer, gets none and the
// page draws its own stand-in.
//
// The image addresses are looked up rather than guessed: Steam keeps a newer game's images under a
// hashed folder (…/apps/<id>/<hash>/header.jpg), so the plain address only works for older games.
// What Steam answers is never trusted as an address: only file names of plain letters, digits,
// "_", "-" and "/" are put together into an https address on Steam's image server (ART_ORIGIN),
// the one image source the page's Content Security Policy allows besides itself.
//
// Answers are kept for a day (and used past that while a fresh one is fetched), failures are retried
// after a while, and the page never waits on Steam for more than a moment: a game whose art isn't
// known yet gets its stand-in, and its art shows from the next load once Steam has answered.
import type { GameArt, HistoryData } from './types.ts';

/** Where the images are loaded from: added to the page's img-src. */
export const ART_ORIGIN = 'https://shared.akamai.steamstatic.com';

const ART_BASE = `${ART_ORIGIN}/store_item_assets/`;
const ITEMS_API = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';

/** A Steam store page: https://store.steampowered.com/app/1097770/ or …/app/1097770/Aeolis_Tournament/. */
const STORE_PAGE = /^https?:\/\/store\.steampowered\.com\/app\/(\d{1,10})(?:[/?#]|$)/i;

/** A file name as Steam gives it: "header.jpg" or "9efd4e19…/header.jpg". */
const ASSET_FILE = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:jpg|jpeg|png)$/;

/** Steam's address pattern for one game's files: "steam/apps/5367360/${FILENAME}?t=1792440452". */
const ASSET_FORMAT = /^steam\/apps\/(\d{1,10})\/\$\{FILENAME\}(\?t=\d{1,12})?$/;

/** The Steam app id of a store page link, or undefined when the link isn't one. */
export function steamAppId(link: string | undefined): number | undefined {
  const match = typeof link === 'string' ? STORE_PAGE.exec(link.trim()) : null;
  const id = match ? Number(match[1]) : Number.NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/**
 * The art of one item of a GetItems answer, or undefined when it has none the page can use. Only
 * the item's own folder on Steam's image server is ever addressed.
 */
export function artFromItem(item: unknown, appId: number): GameArt | undefined {
  if (typeof item !== 'object' || item === null) return undefined;
  const { assets } = item as { assets?: unknown };
  if (typeof assets !== 'object' || assets === null) return undefined;
  const files = assets as Record<string, unknown>;
  const format = typeof files.asset_url_format === 'string' ? ASSET_FORMAT.exec(files.asset_url_format) : null;
  if (!format || Number(format[1]) !== appId) return undefined;
  const version = format[2] ?? '';

  const address = (key: string): string | undefined => {
    const file = files[key];
    if (typeof file !== 'string' || !ASSET_FILE.test(file)) return undefined;
    return `${ART_BASE}steam/apps/${appId}/${file}${version}`;
  };
  // The header carries the game's logo; a game without one still has its main capsule.
  for (const [one, two] of [
    ['header', 'header_2x'],
    ['main_capsule', 'main_capsule_2x'],
  ] as const) {
    const src = address(one);
    if (!src) continue;
    const src2x = address(two);
    return { src, ...(src2x && { src2x }) };
  }
  return undefined;
}

export interface ArtLookup {
  /**
   * The art known for these apps, by app id. Never rejects; apps without art are left out. Apps not
   * asked about lately are looked up in the background: the call waits a moment (`waitMs`) only for
   * apps it has never seen, so a slow Steam never holds up the page for long.
   */
  find(appIds: readonly number[]): Promise<Map<number, GameArt>>;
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
  /** How long after a failed lookup Steam is asked again. */
  retryMs?: number;
  /** Called when a lookup that find() didn't wait for has finished: what is known has changed. */
  onUpdate?: () => void;
  log?: { warn(message: string, err?: unknown): void };
}

interface Kept {
  art?: GameArt;
  /** When to ask Steam again. */
  until: number;
}

/** Most entries kept before expired ones are dropped (only the last sessions' games are ever asked for). */
const MAX_KEPT = 500;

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

  async function ask(appIds: readonly number[]): Promise<Map<number, GameArt | undefined>> {
    const input = {
      ids: appIds.map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'US' },
      data_request: { include_assets: true },
    };
    const url = `${ITEMS_API}?input_json=${encodeURIComponent(JSON.stringify(input))}`;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Steam answered HTTP ${response.status}`);
    const body: unknown = await response.json();
    const items = (body as { response?: { store_items?: unknown } } | null)?.response?.store_items;
    if (!Array.isArray(items)) throw new Error('Steam answered without store_items');
    const found = new Map<number, GameArt | undefined>(appIds.map((id) => [id, undefined]));
    for (const item of items) {
      const id = (item as { appid?: unknown } | null)?.appid;
      if (typeof id === 'number' && found.has(id)) found.set(id, artFromItem(item, id));
    }
    return found;
  }

  /** Asks Steam about these apps and keeps the answer. Never rejects. */
  async function refresh(appIds: readonly number[]): Promise<void> {
    try {
      const answers = await ask(appIds);
      const until = now() + keepMs;
      for (const [id, art] of answers) kept.set(id, art ? { art, until } : { until });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      safely(() => options.log?.warn(`History page: couldn't look up game art on Steam (${reason})`));
      // Keep whatever art was known before, and ask again later rather than on every request.
      const until = now() + retryMs;
      for (const id of appIds) kept.set(id, { ...kept.get(id), until });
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
      if (due.length > 0) {
        const lookup = refresh(due);
        for (const id of due) asking.set(id, lookup);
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

      const found = new Map<number, GameArt>();
      for (const id of ids) {
        const art = kept.get(id)?.art;
        if (art) found.set(id, art);
      }
      return found;
    },
  };
}

/** The page data with art added to the games of its recent sessions. Never fails: a game Steam has no art for keeps none. */
export async function withArt(data: HistoryData, lookup: ArtLookup | undefined): Promise<HistoryData> {
  if (!lookup || data.recent.length === 0) return data;
  const links = new Map(data.games.map((game) => [game.name, game.link]));
  const appOf = (name: string): number | undefined => steamAppId(links.get(name));
  const ids = data.recent.flatMap((session) => session.games.flatMap((game) => appOf(game.name) ?? []));
  if (ids.length === 0) return data;

  let found: Map<number, GameArt>;
  try {
    found = await lookup.find(ids);
  } catch {
    return data;
  }
  return {
    ...data,
    recent: data.recent.map((session) => ({
      ...session,
      games: session.games.map((game) => {
        const id = appOf(game.name);
        const art = id === undefined ? undefined : found.get(id);
        return art ? { ...game, art } : game;
      }),
    })),
  };
}
