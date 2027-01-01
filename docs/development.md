# Working on Listly

How to use Listly is in [README.md](../README.md), and how to send a change is in [CONTRIBUTING.md](../CONTRIBUTING.md). This page is about the code.

## Start from a clone

You need Node.js 22.13 or newer, Git and Google Chrome.

```
git clone https://github.com/dpaguba/listly.git
cd listly
npm ci
npm start
```

Open <http://127.0.0.1:4310>. The first screen asks for your name and where to keep the products. Press `Ctrl+C` to stop.

For work on the code choose **On this computer** and invented products. Publishing, signing in, **Refresh categories** and **Ads** use the real sites and your real account, also in a clone.

### Setup with .env

With a complete `.env` in the root, Listly uses Notion and never shows the first screen. Its values win over what the first screen saved.

1. Create a Notion connection and an empty page, and give the connection access to the page: steps 1 to 4 of [the Notion setup](notion.md#set-up-first-person).
2. Copy `.env.example` to `.env`. Fill in `NOTION_TOKEN` and `LISTLY_USER`, and leave `NOTION_DATA_SOURCE_ID` empty.
3. Run `npm run setup:notion -- <page-id>` once. The page ID is the 32 letters and digits at the end of the page's address, before any `?`.
4. Copy the printed `NOTION_DATA_SOURCE_ID=...` into `.env`, then run `npm start`.

Two people who share a database need different values for `LISTLY_USER`. Never commit `.env`.

## Layout

```
server/src/            Node and TypeScript, run directly with tsx (no build step)
  index.ts, start.ts, run-server.ts, stop-signal.ts   start and shutdown
  app.ts               HTTP routes, events, the check of Host and Origin
  config.ts            .env and the local folders
  storage.ts           the saved storage choice
  setup.ts             checks what was entered on the first screen
  front-door.ts        serves the first screen, then hands over to the app
  model.ts             domain types and zod schemas
  sqlite/              the store on this computer, and reading its photos
  notion/              columns (schema), mapping, request queue, store, setup
  photos.ts            resize and HEIC conversion
  photo-cache.ts       disk cache filled from the store, with the small photos
  product-list.ts      the product list kept in memory for showing it
  prompt.ts            the prompt and the parser of Claude's answer
  claim.ts, publish.ts publishing
  listing-status.ts    "check by hand" answers, "Taken down" and deleted ads
  record-sale.ts, sales.ts
  deletion.ts, delete-in-terminal.ts        delete all or chosen Kleinanzeigen ads, or that of one product
  browser/             everything that drives Chrome
server/scripts/        delete-ka
server/test/           server tests and browser fixtures
frontend/              React and Vite, tests next to the code
  src/router.ts, routes.ts   addresses, Back and Forward, scroll positions
  src/cache.ts         what was read from the server, kept while it is refreshed
  src/list-query.ts    filter, search and sorting, as they are in the address
  src/screens/, src/components/
  src/tokens.css       colours, type, spacing, shadows and motion of both themes
  src/styles.css       everything else, using only the tokens
scripts/release/       builds and checks the zip files
```

`server` and `frontend` are npm workspaces with one lockfile in the root. Run `npm install` there.

### Local data

| Path | Holds |
|---|---|
| `data/storage.json` | the storage chosen on the first screen, and the Notion token if it is Notion |
| `data/products/listly.db`, `data/products/photos/` | the products and photos kept on this computer |
| `data/settings.json` | settings |
| `data/photo-cache/`, `data/photo-folders/` | copies of photos, made again when needed |
| `data/categories/` | categories read from the platforms |
| `browser-profiles/` | the Chrome profiles with the sign-ins; `debug/` holds the page after a failed publish |

Git ignores all of it. In a clone these folders are in the repository root. `LISTLY_HOME` moves them to another folder. The start files of the release set it to `~/Library/Application Support/Listly` or `%LOCALAPPDATA%\Listly`, and set `LISTLY_OPEN=1`, which opens the page in the default browser.

## How the parts work together

`npm start` builds `frontend/dist` and starts the server, which serves it together with `/api` on `127.0.0.1:4310` (`LISTLY_PORT` changes the port). Requests with a foreign `Host` or `Origin` are refused.

Products are kept behind the `ProductStore` interface in `model.ts`, which has two implementations:

- **`SqliteStore`** keeps them in `listly.db` through `node:sqlite`, with the photos as files next to it. Deleting a product only marks its row; the row and the photos stay on the disk. The database runs in WAL mode, so a copy of `listly.db` without `listly.db-wal` can miss recent changes. Local photos have `file:` addresses. The photo cache reads them through `fetchPhoto`, which refuses every other address.
- **`NotionStore`** keeps one row per product in a Notion database, everything in properties, the page body empty. At start the server checks that the database has the expected columns. All API calls go through one queue that keeps within 180 requests a minute. Photos are downloaded into the cache, because Notion's file links expire after an hour. The signed links never reach the page.

Until a storage is chosen, every API route except `/api/setup` answers 503 with `"setup": true`, and the page shows the first screen.

The page learns about changes from `/api/events` (server-sent events). The events cover changes made by this computer's server only.

### What is kept in memory, and what never is

This part was made for Notion, which is slow and can change from outside. The local store goes through the same code.

Reading the list from Notion takes about a second, so two copies exist, and both serve the eyes only.

- **In the server**, `product-list.ts` answers `GET /api/products` and `GET /api/sales` from a list that is up to five minutes old. Requests at the same moment share one read. `?fresh=1` always reads Notion, with a read that begins after the request: while one is running, the next one follows it. What this server writes or reads goes into the list at once. A read counts from its beginning and a write from its end, so an old answer never replaces a newer one. Notion's list can lag behind, so for a minute what was written or read about a single product stays, unless the listed row has a later edit time. Edit times are cut to the minute, so a change the other person makes in that same minute can show up late. When a write fails or two writes to one product overlap, the list is dropped, and a list that was being read is read again.
- **In the page**, `cache.ts` shows what it knows and refreshes it in the background: when a screen opens, when the person comes back to the window and after an event of the server. A visit first takes the list in memory if there is nothing to show, and always asks for a fresh one. The tooltip of the refresh button says when the screen was read, and only a fresh read that succeeds takes "May be out of date" away again. Nothing is read on a timer.

So a change made in Notion or on the other computer appears after the background refresh.

A correction of a sale carries only the parts the person changed. The server checks them against the sale it has just read and writes nothing else.

**Nothing is decided from these copies.** The store that `claim.ts`, `publish.ts`, `listing-status.ts`, `deletion.ts`, the sale checks and the settling at start receive reads the real store on every `get` and `list`. Only `products.read()` uses the memory, and only the two routes above call it. Keep it that way.

`GET /api/products/:id` always reads the store. A product opened from the list is shown from the page's copy and read again; what the person has typed meanwhile stays.

### Photos and files

`/api/products/:id/photos/:key` is the full photo. With `/thumb` it is a WebP of 560 by 560 pixels, made once and saved next to the original as `<key>.560.webp`. There are no other sizes. A photo never changes under its key, so browsers keep both for good.

The built files in `/assets/` carry a hash in their name and are kept for good too, compressed. `index.html` is checked on every load. Other answers of `/api` are never stored.

### Addresses

`/` (with `?status=`, `?q=`, `?sort=`), `/products/<id>`, `/new`, `/sales?year=`, `/ads`, `/guide` and `/settings`. The server answers every other path without a file extension with the page.

`router.ts` asks its guard before a screen is replaced, also for the browser's Back button: the address goes back to the shown screen while the question is open or a save is running.

One `OneAtATime` lock covers publishing, signing in, reading categories and deleting, as they share the Chrome profiles.

### Controls

The page draws every control itself, so that both themes and both systems look the same. Use the parts in `src/components/` instead of `select`, `type="date"`, `type="number"`, `progress`, `title` or `window.confirm`:

- `Popup.tsx` is under everything that opens over the page: `Dropdown`, the calendar of `DateField` and `Tooltip`. It is a popover in the browser's top layer, so no dialog or panel cuts it off. The messages (`toasts.ts`) are one too.
- `DateField` holds the text as typed (DD.MM.YYYY). `parseDay` in `dates.ts` turns it into YYYY-MM-DD, which is all the server gets. Days are counted in UTC, never in the time zone of the computer.
- The question before leaving is a `ConfirmDialog` in `App.tsx`. The router waits for the answer, with the address of the open screen restored meanwhile. Another Back during the question asks again and answers the first with no. The dialog takes the focus out of the field that is being typed in. `isLeaving` in `pending.ts` keeps that from saving it. A click on a link has left the field already, so it saves, and the page leaves when the save is through.

What stays with the system: its file window, and the browser's own question when a tab with unsaved input is reloaded or closed. A page can replace neither.

## npm scripts

Run them in the root.

| Script | Does |
|---|---|
| `npm start` | builds the page and starts Listly |
| `npm run dev` | server with restart on change, and Vite |
| `npm test` | server and frontend tests |
| `npm run typecheck` | both workspaces |
| `npm run setup:notion -- <page-id>` | creates the Notion database once, for the `.env` setup |
| `npm run delete:ka` | deletes all ads of your Kleinanzeigen account after you type their number. **They cannot be restored.** Needs the `.env` setup |
| `npm run release:build` | builds the zip for the system it runs on, in `release/` |

## Development mode

`npm run dev` starts the server with `tsx watch` and Vite on <http://127.0.0.1:5183>. Open that address. Vite forwards `/api` to the server and reads `LISTLY_PORT` from `.env`. The port 5183 is written in both `frontend/vite.config.ts` and `server/src/start.ts`.

Dev mode uses the same storage and the same browser profiles as `npm start` in this clone.

**Do not publish or delete from dev mode.** A saved file restarts the server in the middle of the work.

## Tests

`npm test` runs Vitest in both workspaces. Notion is replaced by fakes (`test/fake-notion.ts`, `test/memory-store.ts`), the account by `test/fake-account.ts`. No `.env` is needed.

Several server tests start the installed Google Chrome (Playwright channel `chrome`), headless. No Playwright browser download is needed.

The test of Ctrl+C (`stop.test.ts`) is skipped on Windows, which cannot send that signal to another process.

The prompt fixtures are compared byte for byte, so they need LF line endings. `.gitattributes` keeps all text files at LF, also on Windows.

### The network block

`server/test/no-network.ts` runs before every server test file, whether Vitest is started in the project folder or in `server`:

- every Chrome started through `chromium.launch` or `launchPersistentContext` resolves no host names;
- `fetch` reaches only servers that the test itself started.

Browser tests answer requests with fixtures through `context.route`, so the pages can carry the real addresses without any traffic.

The block does not cover child processes, Node's `http` module or other ways to start a browser. The processes in `test/processes/` use fakes for that reason. Keep new tests inside these limits, and never let a test reach Notion, Kleinanzeigen or Vinted.

## The publishing claim

Two people can share a Notion database, and Notion has no locks, so a product carries a mark: `Publishing by`, `Publishing since`, `Publishing on`.

1. Read the row. Refuse if it is online, in "check" or claimed.
2. Write the claim and read it again. Go on only if it is ours.
3. Fill in the form.
4. Read once more right before the submit (or before handing the form to the person).

`failed` is written only when the form was certainly not sent. In doubt the listing becomes `check`. There is no timeout that decides an outcome, and no automatic retry.

Limits:

- It is not atomic. Two clicks within the same moment can still both get through.
- A claim is identified by name and platform, because Notion cuts times to the minute. So each computer needs its own `LISTLY_USER`.
- At start a server settles every claim that carries its own user name: the listing becomes `check`.
- A claim left by the other computer stays until a person presses **Release**.

With "stop before submitting" the claim is held while the tab is open, and Listly watches the tab for the confirmation page.

## Deleting ads

`deletion.ts` reads the whole account, compares it with the list the person saw and removes only the chosen ads, one at a time. After each one it reads the list again. The terminal command always chooses all.

`POST /api/products/:id/listings/kleinanzeigen/delete-ad` deletes the ad of one product, for example after its sale. It goes only by the ad ID in the product's link, never by the title. An ad that is not in the signed-in account may be online in the account of the other person, so the listing stays as it is and the person is asked to look.

- Nothing is deleted while a product has a claim for Kleinanzeigen. Notion's query can lag some seconds, so this is checked at the start and once more right before the first ad. The deletion of a single ad also reads its product again there. A claim that the query does not show by then is missed.
- A deleted ad clears the listing of its product. A sold product keeps its status and its sale.

## Selectors

The platforms change their pages. The selectors are in:

| File in `server/src/browser/` | Covers |
|---|---|
| `kleinanzeigen.ts` | the new ad form, categories, confirmation |
| `vinted.ts` | the Vinted form |
| `kleinanzeigen-account.ts` | "Meine Anzeigen" and deleting |
| `categories.ts` | reading the category trees |
| `sessions.ts` | the sign-in addresses |

When a publish does not succeed, a screenshot and a copy of the page are saved in `browser-profiles/debug/` if the tab is still open. They show your account, so keep them on your computer and remove personal data before making a fixture from one.

To check selectors against the real site **without submitting**:

1. Run `npm start` (not dev mode).
2. In Settings switch on **Stop before submitting**.
3. Publish a test product. Listly fills in the form and waits.
4. Compare the form with the product, then **close the tab without pressing the site's button**.
5. The listing now shows "check by hand". Answer **It is not online**.

Then update the fixtures in `server/test/fixtures/browser/` and the tests with what changed. There is no safe way to try the account deletion on the real site: stop at the list.

## CI

`.github/workflows/ci.yml` runs the typecheck and the tests on macOS and Windows. It needs no secrets.

## Conventions

Commits are Conventional Commits: one English line, no body, no trailers. Comments only where a name cannot carry the meaning.

## Releases

1. Update the version in `package.json` and the text in [release-notes.md](release-notes.md), and merge that into `main`.
2. Push a tag such as `v1.0.0`.
3. The `release` workflow runs the tests, builds a zip on each system and creates a **draft** release with the zips and `SHA256SUMS.txt`.
4. Download each zip with a browser and start it once by hand. Only a file from a browser shows the warnings that people will see.
5. Paste in the release notes and publish the draft.

The zips are not signed. They must never contain `.env`, `data/`, `browser-profiles/` or `uploads/`; a test checks that.
