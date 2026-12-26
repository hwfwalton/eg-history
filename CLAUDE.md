# eg-history

Web page with the record of a community's weekly game night sessions, served from a folder of files (see
the README). It has two sections: History (`/`) and Games (the list at `/games`, a page per game at
`/games/<slug>`). Nothing to do with Discord: the record is written by the bot,
[eg-discord-bot](https://github.com/hwfwalton/eg-discord-bot), and this site only reads it. Deployed with
Docker Compose (see the README). Personal, uncommitted notes (servers, deployment) live in the gitignored
`CLAUDE.local.md`, if present.

## Relationship with the bot

- One way: the bot writes the folder (`sessions.csv`, `games.csv`, `next.json`), the site reads it and
  never writes to it (its compose file mounts the folder read-only). The site has no Discord token and must
  keep working while the bot is down.
- `src/record.ts` (+ its test) is kept identical to `src/features/history/record.ts` in eg-discord-bot,
  which writes these files with the same code. Change both together, and keep the append functions here
  even though the site doesn't use them.
- `next.json` is the bot's `NextSession` plus `updatedAt` (`next.ts`). It is optional: missing, unreadable,
  invalid or in the past (in `TIMEZONE`) means no next session is shown, never an error on the page.
- The CSV columns and `next.json`'s shape are the contract between the two repos. Change them only together
  with the bot, and keep reading older files.
- A game's page address is made from its name in `games.csv` (`slug.ts`). Correcting a name there changes the
  address, and links to the old one answer 404: tell the owner before renaming a game.

## Stack and conventions

- TypeScript run **directly by Node 24** (type stripping): no build step, no bundler. `tsc` is type-check only.
  - Relative imports must use the `.ts` extension.
  - No enums, namespaces, or constructor parameter properties (`erasableSyntaxOnly`).
  - Use `import type` for type-only imports (`verbatimModuleSyntax`).
- **No runtime dependencies**: Node built-ins only (`node:http`, `node:fs`, `node:module`, `Intl`). Dev
  dependencies are TypeScript, Vitest and `@types/node`.
- Layout: `config.ts` (env), `store.ts` (reads the folder, caches for 30 s), `record.ts` (CSV parsing),
  `next.ts` (`next.json`), `time.ts` (dates in `TIMEZONE`), `stats.ts` (every number the page shows, typed by `types.ts`;
  also each game's slug, rank, longest run and similar games), `slug.ts` (a game's address: made in
  `stats.ts`, recognised in `server.ts`), `art.ts` (what Steam has for the record's games: pictures,
  description, release year), `server.ts` (the request handler), `index.ts` (starts the server). Pure logic
  in small modules with tests; `index.ts` is the only file with side effects.
- The page's script (`src/client/`) is browser TypeScript with its own `tsconfig.json` (DOM types);
  `server.ts` strips the types with `node:module` and serves each file under its `.ts` name, so: erasable
  syntax only, `.ts` import extensions, and only `import type` from outside `client/`. The page only draws:
  the record's statistics are computed on the server. It counts only what a chart needs from a game's own
  dates (sessions per year, dots per month).
- The page has three views, chosen by the address (`route.ts`, `router.ts`): History (`history.ts`, built
  once and kept), the games list (`gamelist.ts`, logic in `listing.ts`) and a game's page (`gamepage.ts`,
  `gamesessions.ts`; logic in `gamefacts.ts`, `timeline.ts`). `gameart.ts` is what the two Games views share
  (pictures, stand-ins, dotted lines); History uses its picture and its link to a game's page as well.
  - Links between views are real `<a href>`s; the router follows them in the page. What it does with a click
    is decided in `linkAction` (`route.ts`), which is pure and tested. A view that rewrites its own query
    passes the entry's state on: `history.replaceState(history.state, '', url)`.
  - The client's tests run without a DOM, so logic goes into the pure modules, not the ones that draw.
  - `route.ts` repeats `slug.ts`'s address rule (the page can't import server code); `route.test.ts` checks
    that they agree.
  - Three stylesheets: `styles.css` (shared, and History), `gamelist.css`, `gamepage.css`. A game's stand-in
    has the same box class as the picture it replaces, so what is only for the picture goes under
    `img.<class>`.
- A strict CSP is sent (no inline scripts or styles), and everything from the record and from Steam goes into
  the page as text (`textContent`), never as HTML. Only http(s) links from `games.csv` are kept. Pictures
  come only from `ART_ORIGIN`, at addresses `art.ts` builds from file names it has checked. The one outside
  script allowed is Cloudflare Web Analytics (`ANALYTICS_ORIGIN` in `server.ts`), which Cloudflare adds to the
  page itself; it also needs `Referrer-Policy` to stay `same-origin`, not `no-referrer`.
- The server is read-only: requests are only ever matched against a fixed table of routes, never joined onto
  a folder. The one exception to the table is a game's address: a strict pattern, then looked up among the
  record's games (`Array.some`, never as an object key). An unknown game is a 404 with the page as its body.
  One slash too many is redirected (308) to an address rebuilt from the checked slug, never from the request
  as written. Requests under a Host name that isn't an IP address, `localhost` or in `ALLOWED_HOSTS` are
  refused (DNS rebinding).
- The record holds the community's own data: it lives in the gitignored `data/` (or wherever `DATA_DIR`
  points), never in git. Test data is made up.
- Vitest for tests, colocated as `*.test.ts`. Run `npm run check` before calling work done.
- CI (`.github/workflows/ci.yml`) runs `npm run check` on pushes and pull requests, and on `master` publishes
  the image to `ghcr.io/hwfwalton/eg-history` (`latest` and `sha-<commit>`), which the deployment pulls.
  Actions are pinned to commit SHAs with the version in a comment.
- Config comes only from env (`src/config.ts`). A bad setting stops the site at startup with a clear message.
- Check page changes visually with `scripts/screenshot.sh` (light and dark, each section touched) before
  calling them done. For the Games section: the list in each density (`?density=`), and the pages of a game
  with art, one without, and one played once.
