# Listly

A desktop app for reselling on **Kleinanzeigen.de** and **Vinted.de**.

Drop the photos of a thing you want to sell. Listly writes a long German prompt,
you paste it into claude.ai together with the photos, and paste the answer back.
One button then fills the listing form on the platform, in a real Chrome, signed
in as you.

Nothing leaves your machine. No server, no account, no cloud. **No API key
either** — the writing goes through your ordinary claude.ai session, which a Max
subscription already covers. Running cost: nothing.

## How one listing happens

1. **New product** → drop the photos in. They are turned upright, scaled to
   2000 px on the longest side and stored locally.
2. Add anything the photos do not show: the size, a stain, when you bought it.
3. **Prepare for claude.ai** builds the prompt. Copy it, open a new chat, paste,
   drag the photos in from the folder Listly opens for you.
4. Paste Claude's JSON answer back and press **Apply**. Title, brand, size,
   colour, material, condition, price and the description fill themselves in.
5. Fix anything you disagree with.
6. **Publish**, per platform, either of two ways:
   - *Open the form, filled in* — the browser opens with everything typed in and
     you press Veröffentlichen yourself. Safer.
   - *Publish automatically* — Listly presses it. Turn this on once you have
     watched the other one work.
7. When it sells: **Sold**, then delete everything or just the photos.

## What is inside

```
listly/
├── crates/
│   ├── core/      listly-core     domain, SQLite, photos, prompt, drafts
│   └── browser/   listly-browser  the Chrome automation and both adapters
├── src-tauri/                     the desktop shell: commands, window
├── frontend/                      React + TypeScript + Vite
├── archive/                       the Next.js app this replaced
└── docs/superpowers/              the design and the implementation plan
```

`crates/core` never depends on `tauri`, and a test fails if it ever does. That
keeps the whole domain testable on a machine with no GUI toolkit.

## Running it

Requirements: Rust (stable), Node 22+, and **Google Chrome**. Listly drives real
Chrome rather than a bundled Chromium because both platforms recognise the
bundled build.

```bash
npm --prefix frontend install
cargo tauri dev            # or: npm --prefix frontend run dev, in another shell
```

Set `LISTLY_CHROME` if Chrome lives somewhere unusual.

### Signing in, once per platform

Settings → **Open the sign-in page**. A browser window opens with a profile of
its own. Sign in the way you normally would: password, two-factor, captcha,
whatever the platform asks. Then press **Done, save the session**. The whole
profile is written to disk and reused from then on.

### Category trees, optional

Settings → **Refresh categories** walks the platform's category tree and stores
it. When a tree is there, the prompt shows it to Claude and asks for a real
category path, which the Kleinanzeigen adapter then clicks through. Without it
everything still works; you just pick the category by hand.

The same thing from a terminal:

```bash
cargo run --bin scrape-categories -- kleinanzeigen
cargo run --bin scrape-categories -- vinted
```

## Where your data lives

Everything sits under one directory: the application data directory for
`com.dpaguba.listly`, or wherever `LISTLY_DATA_DIR` points.

| | |
|---|---|
| Database | `listly.db` |
| Photos | `uploads/<product-id>/` |
| Browser profiles | `browser-profiles/<platform>-profile/` |
| Screenshots of failures | `browser-profiles/debug/` |
| Category trees | `categories/` |

**Coming from the old Next.js version?** The schema did not change. Copy
`data/listly.db`, `uploads/` and `browser-profiles/` out of the old project
directory into the new one and everything opens as it was.

Back these up like any other personal files. Nothing else has a copy.

## Tests

```bash
cargo test                                  # 203 tests, core and browser
npm --prefix crates/browser/js test         # 47 tests, the in-page locators
npm --prefix frontend test                  # 48 tests, the interface
npm --prefix frontend run typecheck
```

There is no end-to-end test against Kleinanzeigen or Vinted, and there cannot
be: both are logged-in third-party sites with bot detection, and a test that
posts a real listing is not a test. The archived version had none either.

## Things worth knowing

**Selectors rot.** Both platforms change their forms. When filling stops
working, the failure names a screenshot and a copy of the page in
`browser-profiles/debug/` — that is what the selectors in
`crates/browser/src/kleinanzeigen.rs` and `vinted.rs` should be updated against.
It is the ordinary price of automating sites with no public API.

**Do not publish in bulk.** Twenty listings in a minute is the surest way to get
banned. Two to five minutes between posts.

**If Vinted blocks you anyway**, your IP may already be on a list from earlier
attempts. Wait a day, try from a phone hotspot, or open the same profile by hand
and clear whatever check it shows you; after that the automation usually works
again on the same profile.

**The prompt is the product.** Its twenty style rules against AI-sounding German
are why the listings read like a person wrote them. Changing a word changes what
Claude answers with. It is copied from the archived version exactly, and a test
compares the output byte for byte against what the old implementation produced.

## Deliberately not here

- Scheduled or bulk republishing
- Automatic deletion some days after a sale
- Any paid API, Anthropic's included
- A category picker in the interface — the trees exist for the prompt
- Interface translations. The interface is English; German stays where it is
  content the platforms themselves read.

## Building the shell

`src-tauri` cannot be compiled on the machine this was written on: Windows
blocks freshly built unsigned binaries, and WSL has no gtk and no way to install
one. CI on Ubuntu compiles it, and that job is the only thing standing between a
typo in a command signature and a broken build. `cargo test` at the workspace
root deliberately leaves the shell out so it runs anywhere.
