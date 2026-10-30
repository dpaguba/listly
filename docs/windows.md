# Listly on Windows: first run and fixes

For the person, or the Claude session, that sets up Listly on the second computer and repairs what does not work there. How to use Listly is in [README.md](../README.md), how it is built is in [development.md](development.md).

## State on 30 December 2026

- Listly is meant to run on Windows, and the code avoids anything that exists only on macOS. **It has never been started on Windows.**
- On macOS the typecheck and all 1245 tests pass (828 server, 417 page).
- CI is set up for Windows, but it has not run for this version: the branch `feat/web-notion` was not on GitHub. The last runs of the older version did not start because of the billing limit of the GitHub account.
- Products, photos and sales are already shared. They live in Notion, and nothing has to be copied from the Mac.

## Before you sit down at the Windows computer

On the Mac, or on the web:

1. Put `feat/web-notion` on GitHub. `main` there still holds the old Tauri app, so either merge the branch or clone it by name.
2. Follow "The owner does this first" in [README section 3](../README.md#3-setup-for-the-second-person): repository access, Notion guest, and the values for `.env` through a password manager.

## Set up

Follow README sections 1, 3, 4 and 5. If the branch is not merged yet, clone it like this:

```
git clone -b feat/web-notion <repository address> listly
cd listly
npm ci
```

Use Command Prompt. Three things that go wrong easily:

- Clone into a normal folder such as `C:\Users\<name>\listly`, outside OneDrive. OneDrive locks files while it syncs, and Listly keeps Chrome profiles in its folder.
- `LISTLY_USER` must differ from the name on the Mac. With the same name, a start on one computer ends a publish on the other.
- Never copy `browser-profiles/` or `node_modules/` from the Mac. Sign in again, and let `npm ci` install the Windows builds of `sharp` and `esbuild`.

## Check, in this order

Stop at the first step that fails and fix it before going on. Steps 1 to 6 put nothing online. Step 5 creates a test product in the shared database, so tell the other person.

| # | Do | Expected |
|---|---|---|
| 1 | `npm run typecheck` | no errors |
| 2 | `npm test` | everything passes, except the Ctrl+C test in `stop.test.ts`, which is skipped on Windows |
| 3 | `npm start`, open <http://127.0.0.1:4310> | the products from the Mac, with photos |
| 4 | Settings: sign in to Kleinanzeigen, refresh categories, enter the postal code, switch on **Stop before submitting** | a separate Chrome window opens; after a restart of Listly you are still signed in |
| 5 | Create a product called `TEST` with one JPG and one iPhone HEIC photo, then press **Open photo folder** | both photos appear; Explorer opens with `01.jpg` and `02.jpg`. Press it again with Explorer still open: no error |
| 6 | Give `TEST` a text and a category, press **Publish** for Kleinanzeigen, compare the form, then **close the tab without submitting** | the listing shows "check by hand"; answer **It is not online** |
| 7 | Press `Ctrl+C` in the window of `npm start`, answer `Y` | Listly's Chrome closes and the prompt returns; `npm start` works again right away |
| 8 | Change a note of `TEST` on Windows, open it on the Mac | the change is there |
| 9 | Delete `TEST` | it is gone on both computers |

Then publish one real product, still with **Stop before submitting** on.

Do not try **Delete all Kleinanzeigen ads** as a test. It deletes every ad of the shared account.

## Where to look when a step fails

These are the places where Windows can behave differently. They are guesses about risk, not known bugs.

| Symptom | Look at |
|---|---|
| Chrome does not start, or "Close the Listly Chrome window" although none is open | `launch` and `isProfileInUse` in `server/src/browser/context.ts`. The check reads Chrome's error text, which can differ on Windows. Also look for a leftover `chrome.exe` in Task Manager |
| Sign-in is lost after a restart | the flags `--password-store=basic` and `--use-mock-keychain` in the same file, which were chosen on macOS and Linux |
| Ctrl+C leaves Chrome or Node running | `server/src/stop-signal.ts` and `server/src/run-server.ts`. This has no automatic test on Windows |
| `EBUSY` or `EPERM` when opening the photo folder | `server/src/photo-folder.ts` |
| Explorer does not open | `openFolder` in `server/src/index.ts`, which uses the `open` package |
| HEIC photos fail | `server/src/photos.ts` |
| Prompt tests fail on every line | line endings: run `git ls-files --eol server/test/fixtures`, the files must be `w/lf` |
| A wrong path with mixed `\` and `/` | `server/src/config.ts`, where the folders are defined |

After a failed publish, `browser-profiles/debug/` holds a screenshot and the page. They show the account, so do not commit them.

## Work on the code there

Install [Claude Code](https://claude.com/claude-code), open it in the `listly` folder and start with:

> Read docs/windows.md and docs/development.md. We are on Windows. Go through the table in "Check, in this order" with me, one step at a time. Never publish, delete ads or press a submit button yourself.

Rules for a fix:

- Work on a branch such as `fix/windows-<what>`, never with uncommitted changes on both computers.
- Add a test that fails without the fix. If it can only fail on Windows, say so in its name.
- Run `npm run typecheck` and `npm test` on Windows, and again on the Mac after pulling.
- `npm run dev` uses the real Notion database and restarts when a file changes. Never publish from it.
- Never put `.env` in a commit, an issue or a chat.

When a step in the table works, or a guess turns out to be a real bug, update this page.
