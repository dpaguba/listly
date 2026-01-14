# Working on Listly

## The layout, and why the boundaries are where they are

`crates/core` holds the domain: the database, the photo pipeline, the prompt and
the draft parser. It **must never depend on `tauri`**. On Linux that crate pulls
in webkit2gtk and gtk3, and binding the domain to it would mean no test could
run without a GUI toolkit. `crates/core/src/lib.rs` has a test that reads its
own manifest and fails if `tauri` ever appears in any dependency table, in any
of the spellings Cargo accepts.

`crates/browser` drives Chrome and depends on `core`, never the other way round.
Core knows what a listing is; browser knows how to fill a form with one.

`src-tauri` is argument marshalling and nothing else. Every command is one call
into core or browser plus a `map_err`. It holds no logic because it cannot be
compiled here, so anything with logic in it would be unverifiable until CI.

`default-members` in the workspace manifest excludes `src-tauri`, so
`cargo test` at the root runs without gtk. A second guard test fails if anyone
adds it back.

## What cannot be built here

Neither Windows nor WSL on the development machine can compile `src-tauri`.

- **Windows:** Smart App Control blocks freshly compiled unsigned binaries, and
  a cargo build script is exactly that. `cargo build` fails with `os error
  4551`. Turning it off requires reinstalling Windows.
- **WSL:** no gtk3, no webkit2gtk, no pkg-config, and `sudo` wants a password.

So the CI job on Ubuntu that runs `cargo clippy -p listly` is the only proof the
shell compiles. Push the branch to get it.

There is no Chrome in WSL either, which is why nothing in `crates/browser` that
actually opens a browser has a test. What that crate *does* test is everything
that decides: `plan.rs` turns a product into a complete publish plan as a pure
function, and `js/locators.js` is tested against a real DOM in jsdom.

## Running things

Rust and Node both need their environment loaded first in a non-interactive
shell:

```bash
source ~/.cargo/env
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
```

```bash
cargo test                                  # core and browser
cargo clippy --workspace --exclude listly --all-targets -- -D warnings
cargo fmt --all --check
npm --prefix crates/browser/js test         # the in-page locators, in jsdom
npm --prefix frontend test
npm --prefix frontend run typecheck
```

Point the app at a scratch directory instead of your real data with
`LISTLY_DATA_DIR=/tmp/listly-scratch`.

## How the browser layer fits together

There is no locator engine in the Chrome DevTools Protocol: no `:has-text()`,
no `getByLabel`, no auto-waiting. Playwright had all of it and the Kleinanzeigen
adapter leaned on it heavily, because every attribute field on that form is a
custom combobox rather than a `<select>`.

So the matching lives in JavaScript, in `crates/browser/js/locators.js`, injected
into every page. It finds the element and tags it with `data-listly-target`;
Rust then acts on `[data-listly-target]` with real CDP mouse and keyboard
events. Two things fall out of that: the matching is testable in jsdom, and the
clicks are indistinguishable from a person's.

Every value that becomes a regular expression goes through `escape_pattern`
first, and every argument to a locator call is JSON-encoded by `locator_call`,
so a brand name with a bracket in it cannot break a lookup or the page.

## Anti-detection, and what is easy to lose

Five layers, all carried over from the archived Playwright version:

1. A persistent profile directory, kept whole — cache, history, IndexedDB,
   service workers, permissions.
2. Real Google Chrome, not a bundled Chromium.
3. The stealth init script: `navigator.webdriver`, `chrome.runtime`,
   `navigator.plugins`, `navigator.languages`, `permissions.query`.
4. Headed, without `--enable-automation`, with
   `--disable-blink-features=AutomationControlled`.
5. Your own IP, locale `de-DE`, timezone `Europe/Berlin`, a pinned user agent.

**chromiumoxide's own default arguments work against all of this.** They include
`--enable-automation`, `--lang=en_US` and
`--enable-blink-features=IdleDetection`. The launch turns the defaults off and
passes a curated list instead, and `chrome.rs` has a test that fails if any of
those three ever comes back. Timezone and viewport are set through
`Emulation.setTimezoneOverride` and `Emulation.setDeviceMetricsOverride`, the
same commands Playwright used, rather than through an environment variable or
the OS window size, both of which behave differently per platform.

Nothing here can be verified without a Chrome, so treat this section as the
checklist to re-run by hand on a machine that has one.

## Conventions

Commits are Conventional Commits, English, one line, no body and no trailers.
The reasoning for a change belongs in the pull request description.

No code comments except doc comments on public API where the name genuinely does
not carry the meaning. A comment that explains *what* the code does is a signal
to rename something instead.

Tests come before the code they cover, and each one is watched failing first. If
a test was written after its code, break the code and check that the test
notices — several tests in this repository looked right and tested nothing until
that was done to them.
