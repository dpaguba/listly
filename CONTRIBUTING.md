# Contributing to Listly

Bug reports, ideas, documentation and code are welcome, in English or German. By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Report a bug or suggest something

Use the [issue forms](https://github.com/dpaguba/listly/issues/new/choose). Questions go to [Discussions](https://github.com/dpaguba/listly/discussions), security problems to [the private form](SECURITY.md).

Issues are public. Leave out tokens, passwords, addresses, buyers' names and anything that shows your account. The files in `browser-profiles/` and `data/` never belong in an issue.

## What fits

Very welcome:

- repairs after Kleinanzeigen or Vinted changed a form
- fixes for Windows and for first-time users
- clearer texts and documentation
- accessibility and tests

Please open an issue first for larger changes: a new platform, a new storage, a new dependency or a new screen.

These will not be merged:

- bypassing bot detection, captchas, rate limits or blocks, or hiding that a browser is automated
- publishing many ads at once, automatic reposting, or using several accounts for one person
- collecting other people's ads or data
- telemetry, or sending data anywhere the person did not choose
- publishing or deleting without a clear decision by the person

## Set up

You need Node.js 22.13 or newer, Git and Google Chrome.

```
git clone https://github.com/<your name>/listly.git
cd listly
npm ci
npm run dev
```

Open <http://127.0.0.1:5183> and choose **On this computer**. How the code is organised is in [docs/development.md](docs/development.md).

**Do not publish or delete ads from `npm run dev`.** It restarts when a file changes, even in the middle of the work. Trying a form with `npm start` uses your real account and carries [the risk described in the README](README.md#the-rules-of-the-platforms). Keep **Stop before submitting** on.

## Tests

```
npm run typecheck
npm test
```

- Write a test that fails without your change.
- Tests use no network and no real accounts. Some start the installed Chrome without a window, with saved pages.
- Invent all examples. A page saved from a platform must not contain names, addresses, IDs or photos of real people.

CI runs both commands on macOS and Windows.

## Style

- Few comments: only for a reason the code cannot show.
- Texts in the app are short, plain English, without em dashes.
- Use the existing components and the values in `tokens.css`.

## Commits and pull requests

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), in English and on one line:

```
fix(server): keep the photo order on Vinted
```

Keep each pull request to one subject. Say what changes for the person who uses Listly and how you checked it. For a change to a form, name the platform and the date on which you saw the new form.

You may use AI tools. You are still responsible for the change, so read it and test it before you send it.

Your contribution is published under [AGPL-3.0-only](LICENSE), like the rest of Listly.
