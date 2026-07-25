# Listly

Listly helps two people sell their things on Kleinanzeigen and Vinted: it keeps the products, helps Claude write the German texts, fills in the listing forms in Google Chrome and records the sales. It runs on your own computer and you use it in your web browser.

Where things live:

| What | Where |
|---|---|
| The code | GitHub |
| Products, texts, photos, sales | Notion, shared by both of you |
| Sign-ins to Kleinanzeigen and Vinted | Only on each computer |

## 1. Install

On macOS and on Windows:

- [Node.js](https://nodejs.org) 22.13 or newer. The LTS installer is the right one.
- [Git](https://git-scm.com). On macOS, typing `git --version` in Terminal offers to install it.
- [Google Chrome](https://www.google.com/chrome/). Listly needs Chrome itself, other browsers do not count.

The commands below are typed into Terminal (macOS) or Command Prompt (Windows).

## 2. First setup (owner, once)

1. Get the code:

   ```
   git clone <repository address> listly
   cd listly
   npm install
   ```

2. In Notion, create an empty page called `Listly`.
3. In Notion's settings, create an internal connection (also called an integration) and copy its secret token. Then open the `Listly` page and add the connection to it (the `•••` menu, then Connections).
4. Create your settings file.

   macOS:

   ```
   cp .env.example .env
   open -e .env
   ```

   Windows:

   ```
   copy .env.example .env
   notepad .env
   ```

5. Fill in `NOTION_TOKEN` (the token) and `LISTLY_USER` (your name). Leave `NOTION_DATA_SOURCE_ID` empty for now. Save.
6. Create the database. The page ID is the 32 letters and digits at the end of the address of your `Listly` page.

   ```
   npm run setup:notion -- <page-id>
   ```

7. The command prints one line, `NOTION_DATA_SOURCE_ID=...`. Copy it into `.env` and save.

Run this only once. The database must keep its column names and types.

## 3. Setup for the second person

The owner does this first:

- On GitHub, add the second person as a collaborator of the repository.
- In Notion, invite them as a **guest** on the `Listly` page. Do not add them as a workspace member: a second member puts the free plan under a block limit.
- Give them `NOTION_TOKEN` and `NOTION_DATA_SOURCE_ID` privately, for example in person or through a password manager. **Never put them on GitHub**, not in a file, an issue or a comment. The `.env` file stays on your computer.

The second person:

1. Accepts both invitations and installs the programs from step 1.
2. Gets the code. GitHub asks you to sign in. If the command line refuses your password (usual on macOS), clone the repository with [GitHub Desktop](https://desktop.github.com) and open Terminal in that folder.

   ```
   git clone <repository address> listly
   cd listly
   npm install
   ```

3. Creates `.env` as in step 2.4 and fills in:

   ```
   NOTION_TOKEN=<the same as the owner>
   NOTION_DATA_SOURCE_ID=<the same as the owner>
   LISTLY_USER=<your own name, different from the owner's>
   ```

**The two names must be different.** With the same name, starting Listly on one computer would end a publish that is running on the other.

## 4. Start, stop, update

In the `listly` folder:

```
npm start
```

Wait for `Listly is running`, then open <http://127.0.0.1:4310> in your browser. Keep the terminal window open while you work.

To stop, press `Ctrl+C` in that window. Do this instead of just closing the window, so that Listly can save where it was.

To update, stop Listly, then:

```
git pull
npm install
npm start
```

## 5. Before the first listing

Do this once on each computer, in **Settings**:

1. **Sign in.** Under Platform sessions, press **Open the sign-in page** for Kleinanzeigen. Sign in yourself in the Chrome window that opens, then press **Done, save the session**. Do the same for Vinted if you use it. Listly uses its own Chrome profile, separate from your everyday Chrome.
2. **Refresh categories** for each platform you use (about a minute each). Without this, Claude cannot pick a category and Listly will not publish.
3. **Postal code**: type yours, so that the Kleinanzeigen form has it.
4. **Stop before submitting**: see section 7.

## 6. Daily use

**New product**

1. Press **New product**, drop the photos in (up to 20, iPhone HEIC works) and add notes about what the photos do not show: size, stains, age.
2. Press **Create product**.

**Text from Claude**

1. Press **Prepare for claude.ai**, then **Copy the prompt**.
2. Press **Open claude.ai** and paste the prompt into a new chat.
3. Press **Open photo folder** and drag the photos into the chat.
4. Copy Claude's whole JSON answer, paste it into **Claude's JSON answer** and press **Apply the answer**.
5. Check the title, price and description, and change what you like. A field is saved when you click out of it.

**Publish**

Press **Publish** under Kleinanzeigen or Vinted and watch the Chrome window. Listly tells you when it needs you, for example to choose a category. It publishes one product at a time. Leave a few minutes between listings.

Kleinanzeigen takes whole euros only and titles of up to 65 characters.

**"check by hand"**

Listly could not tell whether the listing went online. Look at your listings on the platform, then answer **It is online** or **It is not online**. Do this before anything else, so that the product does not end up online twice.

**"Being published by ..."**

One of you is publishing this product. If that mark stays although nobody is working on it, ask the other person first, then press **Release**. Listly then asks you to check the listing.

**Taken down**

Listly does not remove single listings. Remove the listing on the platform, then press **Taken down**. After that you can publish the product again.

**Sold**

1. Press **Sold**.
2. Type the price you really got (`0` means given away). Check date, platform and seller, then **Save**.
3. Remove the listing on the platform yourself and press **Taken down**. Listly reminds you.

**Edit sale** corrects a mistake. The **Sales** page shows totals per month and year.

## 7. Stop before submitting

By default Listly fills in the form **and submits it**. With **Stop before submitting** switched on in Settings, it fills in the form and you press the last button yourself. The setting belongs to one computer.

- Switch it on for your first listings, until you trust the result.
- Keep it on for **Vinted**. Listly does not fill in the category, size or condition there.
- If you close the tab without submitting, the listing shows "check by hand". Answer **It is not online**.

## 8. Delete all Kleinanzeigen ads

This deletes **every ad of the whole shared account**, also ads made without Listly. **It cannot be undone.** Tell the other person before you start. Products, texts and photos stay in Listly.

- In the page: **Settings**, then **Show all ads**. Nothing is deleted yet. Read the list, type the number of ads and press **Delete all ads**.
- In the terminal: `npm run delete:ka` does the same and asks for the number. Close Listly's Chrome window first.

Listly deletes one ad at a time and stops at the first problem. It cannot delete ads marked as sold, remove those on Kleinanzeigen yourself.

Start it only from `npm start` or `npm run delete:ka`, **never from `npm run dev`**: that mode restarts when a file changes, even in the middle of a deletion.

## 9. Risk

Publishing automatically and deleting many ads may break the rules of Kleinanzeigen and Vinted. Your account can be blocked. You use these functions at your own risk.

## 10. Backup

**Notion is the only copy of your new products, texts, photos and sales.** The photos Listly keeps on your computer are a temporary copy and are not complete.

From time to time, export the data: open the Listly database in Notion, then the `•••` menu, **Export**, format **Markdown & CSV**. Open the downloaded file and check that the photos are in it, not only the texts. Keep it somewhere safe.

## 11. Moving old data (owner only)

This copies the products of the old Listly into Notion. It reads `data/listly.db` and `uploads/` in the `listly` folder and changes neither.

```
npm run migrate                  # shows what would happen, writes nothing
npm run migrate -- --write       # copies, then compares everything
npm run migrate -- --verify      # only compares
```

If the connection breaks, wait a minute and run `--write` again. Products that are already in Notion are skipped. `--verify` reports differences for products you have edited since.

## 12. When something goes wrong

| Message | What to do |
|---|---|
| `... is not set` or `... is malformed` | Fix that line in `.env`. On Windows, check that the file is not called `.env.txt`. |
| `Notion does not accept the token` | Check `NOTION_TOKEN`. |
| `Notion cannot find the database` | Check `NOTION_DATA_SOURCE_ID`, and that the connection is added to the `Listly` page. |
| `The Notion database does not have the columns Listly needs` | Someone renamed or changed a column. Change it back as the message says. |
| `Could not reach Notion` | Check the internet connection. |
| `Port 4310 is already in use` | Listly is probably running already: open the address. Otherwise add `LISTLY_PORT=4311` to `.env`. |
| `Listly is not running` | Run `npm start` again. |
| `Google Chrome is not installed` | Install Chrome. |
| `Close the Listly Chrome window and try again` | Close the Chrome window that Listly opened. |
| `Sign in to Kleinanzeigen in Settings first` | Sign in again (section 5). The same for Vinted. |
| `Listly is still ...` | One thing at a time. Finish or close what is open in Chrome. |
| `Before publishing, this product needs: ...` | Fill in what it lists. For a missing category: refresh categories, then get a new answer from Claude. |
| `The settings file is damaged` | Open Settings, check the values and change one to save them again. |
| `The form already contained photos from an earlier try` | Remove the unfinished listing's photos on the platform, then publish again. |
| Windows: `running scripts is disabled on this system` | Use Command Prompt instead of PowerShell. |

For developers: [docs/development.md](docs/development.md).
