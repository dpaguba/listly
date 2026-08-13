# Working on Listly

The setup for using Listly is in [README.md](../README.md). The design is in [the spec](superpowers/specs/2026-12-23-web-notion-design.md) (Ukrainian).

## Layout

```
server/src/            Node and TypeScript, run directly with tsx (no build step)
  index.ts, run-server.ts, stop-signal.ts   start and shutdown
  app.ts               HTTP routes, events, the check of Host and Origin
  config.ts            .env and local folders
  model.ts             domain types and zod schemas
  notion/              columns (schema), mapping, request queue, store, setup
  photos.ts            resize and HEIC conversion
  photo-cache.ts       disk cache filled from Notion
  prompt.ts            the prompt and the parser of Claude's answer
  claim.ts, publish.ts publishing
  listing-status.ts    "check by hand" answers and "Taken down"
  record-sale.ts, sales.ts
  deletion.ts, delete-in-terminal.ts        delete all Kleinanzeigen ads
  migrate.ts, old-data.ts                   one-time move from the old app
  browser/             everything that drives Chrome
server/scripts/        migrate, delete-ka, two throwaway photo checks (spike-*)
server/test/           server tests and browser fixtures
frontend/              React and Vite, tests next to the code
```

`server` and `frontend` are npm workspaces with one lockfile in the root. Run `npm install` there.

Local data, all ignored by git: `data/settings.json`, `data/photo-cache/`, `data/photo-folders/`, `data/categories/` and `browser-profiles/`. The migration reads `data/listly.db` and `uploads/` and never writes to them.

## How the parts work together

`npm start` builds `frontend/dist` and starts the server, which serves it together with `/api` on `127.0.0.1:4310` (`LISTLY_PORT` changes the port). Requests with a foreign `Host` or `Origin` are refused.

At start the server checks that the Notion database has the expected columns. Notion is the only store: one row per product, everything in properties, the page body empty. All API calls go through one queue that keeps within 180 requests a minute. Photos are downloaded into the cache, because Notion's file links expire after an hour. The signed links never reach the page.

The page learns about changes from `/api/events` (server-sent events). The events cover changes made by this computer's server only.

One `OneAtATime` lock covers publishing, signing in, reading categories and deleting, as they share the Chrome profiles.

## npm scripts

Run them in the root.

| Script | Does |
|---|---|
| `npm start` | builds the page and starts Listly |
| `npm run dev` | server with restart on change, and Vite |
| `npm test` | server and frontend tests |
| `npm run typecheck` | both workspaces |
| `npm run setup:notion -- <page-id>` | creates the database once |
| `npm run migrate -- [--dry-run, --write, --verify]` | moves old data |
| `npm run delete:ka` | deletes all Kleinanzeigen ads, after confirmation |

## Development mode

`npm run dev` starts the server with `tsx watch` and Vite on <http://127.0.0.1:5183>. Open that address. Vite forwards `/api` to the server and reads `LISTLY_PORT` from `.env`. The port 5183 is written in both `frontend/vite.config.ts` and `server/src/index.ts`.

Dev mode uses the same `.env`, so the same Notion database and the same browser profiles as normal use.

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

Two people share the account and Notion has no locks, so a product carries a mark: `Publishing by`, `Publishing since`, `Publishing on`.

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

Then update the fixtures in `server/test/fixtures/browser/` and the tests with what changed. There is no safe way to try the account deletion on the real site: stop at the list and press Cancel.

## CI

`.github/workflows/ci.yml` runs the typecheck and the tests on macOS and Windows. It needs no secrets.

## Conventions

Commits are Conventional Commits: one English line, no body, no trailers. Comments only where a name cannot carry the meaning.
