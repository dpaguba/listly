# Security

## Report a vulnerability

**Do not open a public issue.** Use GitHub's private form: [Report a vulnerability](https://github.com/dpaguba/listly/security/advisories/new). You need a GitHub account, and only the maintainers can read the report.

Please write:

- the version of Listly and your system
- what somebody could do, and what they need for it
- the steps to see it, with invented data

Never include real tokens, passwords, Chrome profiles or data of other people.

Listly is maintained in spare time, so there is no promised response time and no reward. Please give us the chance to fix the problem before you write about it in public.

## Versions

Only the [latest release](https://github.com/dpaguba/listly/releases/latest) gets fixes. Listly does not look for updates by itself.

## What is especially interesting

- another website or another device reaching Listly or its data
- a Notion token, a sign-in or a signed photo address appearing in the page, a log or an error message
- a prepared photo or a pasted answer that runs code or reads files
- a release file that contains something it should not

Listly listens only on `127.0.0.1` and refuses requests from other websites. Somebody who already controls your computer or your user account can read Listly's data. That is outside of what Listly can protect. While Listly is running, other user accounts on the same computer can open it as well, so stop it before somebody else uses the computer.

## If you lost something

The data folder contains your sign-ins to Kleinanzeigen and Vinted and, with Notion, the API token. If somebody else may have it:

- change your password on the platforms and sign out everywhere, if they offer it
- replace or delete the token in Notion's [Developer portal](https://app.notion.com/developers/connections)

## Release files

The zips are not signed. Each release has a `SHA256SUMS.txt`, and the README explains [how to compare it](README.md#check-the-download). Listly is offered only on [its release page](https://github.com/dpaguba/listly/releases).
