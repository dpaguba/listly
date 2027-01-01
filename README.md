# Listly

[![Latest release](https://img.shields.io/github/v/release/dpaguba/listly)](https://github.com/dpaguba/listly/releases/latest)
[![Total downloads](https://img.shields.io/github/downloads/dpaguba/listly/total)](https://github.com/dpaguba/listly/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/dpaguba/listly/ci.yml?branch=main&label=CI)](https://github.com/dpaguba/listly/actions/workflows/ci.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue)](LICENSE)

Listly is a free program for people in Germany who sell many used things on Kleinanzeigen and Vinted. You add the photos once. Listly keeps the product, prepares a prompt so that Claude can write the German text, fills in the listing form in Google Chrome and records what you sold it for.

It runs on your own Mac or Windows computer, and you use it in your web browser. There is no Listly account.

Listly is unofficial. It is not affiliated with Kleinanzeigen or Vinted. **Using it can get your account there restricted**, so read [the rules of the platforms](#the-rules-of-the-platforms) before you sign in.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/products-dark.png">
  <img alt="The list of products with photos, prices and status" src="docs/screenshots/products-light.png">
</picture>

## What it does, and what it does not

| | |
|---|---|
| Products | Keeps photos (up to 20 each, iPhone HEIC included), texts, prices and status in one list |
| Texts | Builds a German prompt. You paste it with the photos into your own claude.ai chat and paste the answer back. Listly itself calls no AI |
| Kleinanzeigen | Fills in the form, including category and details. You check it and press the publish button |
| Vinted | Fills in photos, title, description and price. You choose the category, size, condition, brand and colour |
| Sales | Records price, date and platform, with totals per month and year |
| Not included | Messages to buyers, shipping labels, payments, automatic reposting, other marketplaces |

Both sites change their forms from time to time. Then filling in can fail until Listly is updated.

## What you need

- A Mac with macOS 13.5 or newer, or a PC with Windows 10 or 11 and an Intel or AMD processor.
- [Google Chrome](https://www.google.com/chrome/). Listly fills in the forms with Chrome, so another browser is not enough.
- Your own account on Kleinanzeigen, Vinted or both.
- An account on [claude.ai](https://claude.ai) if you want help with the texts. You can also write them yourself.

## Download and start

Open the [latest release](https://github.com/dpaguba/listly/releases/latest) and download the file for your computer under **Assets**:

| Your computer | File |
|---|---|
| Mac with an Apple chip (M1 or newer) | `Listly-<version>-macos-arm64.zip` |
| Mac with an Intel processor | `Listly-<version>-macos-x64.zip` |
| Windows | `Listly-<version>-windows-x64.zip` |

Not sure which Mac you have? Open the Apple menu, then **About This Mac**. It says either "Chip: Apple ..." or "Processor: ... Intel ...".

**Your computer will warn you at the first start.** The files are not signed, because Listly has no paid developer certificate. Neither Apple nor Microsoft has checked them. Download Listly only from the page above, and continue only if you trust it. The code is public, and each release has a file `SHA256SUMS.txt` to [compare your download with](#check-the-download).

### On a Mac

1. Double-click the zip if it is not unpacked yet. Move the new folder to a place where it can stay, for example your Applications folder.
2. Open the folder and double-click **Start Listly.command**. macOS blocks it. Close the message, and do not move the file to the Trash.
3. Open the Apple menu, **System Settings**, **Privacy & Security**. Scroll down to **Security** and click **Open Anyway**. The button is there for about an hour after step 2.
4. Confirm, and enter the password of your Mac if it asks for it.

You do this once per version. Apple describes it in [Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac) and advises against it in general.

When you open the start file, it removes the "downloaded from the internet" mark from Listly's own `app` folder, and only from there. Otherwise macOS would block the image library inside.

### On Windows

1. Right-click the zip and choose **Extract All**. Starting Listly from inside the zip does not work. Choose a normal folder outside OneDrive.
2. Open the new folder and double-click **Start Listly.cmd**. Windows may hide the ending `.cmd`.
3. If "Windows protected your PC" appears, click **More info**, then **Run anyway**.

If there is no **Run anyway**, your computer may be managed by a company, or **Smart App Control** is on. Smart App Control blocks unsigned programs and has [no exception for a single one](https://support.microsoft.com/en-us/windows/smart-app-control-frequently-asked-questions-285ea03d-fa88-4d56-882e-6698afdb7003). Listly may not run on such a computer. We do not recommend switching off this protection just for Listly. More in [Listly on Windows](docs/windows.md).

### The first screen

A window with text opens, and then Listly opens in your browser. Keep the text window open while you work. If no page appears, open <http://127.0.0.1:4310> yourself. This address works only on your computer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/setup-dark.png">
  <img alt="The first screen: your name, and where to keep the products" src="docs/screenshots/setup-light.png">
</picture>

Type your name and choose where your products are kept:

- **On this computer** is right for most people. It needs nothing else.
- **In Notion** is for two people who share one list. It takes a few more steps: [Listly with Notion](docs/notion.md).

Listly cannot move products from one to the other later.

**To stop Listly**, click the text window and press `Ctrl+C`. On Windows, type `Y` if it asks `Terminate batch job (Y/N)?`. To start again, double-click the start file.

## Your first listing

### Once, in Settings

1. Under **Platform sessions**, press **Open the sign-in page** for Kleinanzeigen or Vinted. Sign in by hand in the Chrome window that opens, then press **Done, save the session** in Listly. This Chrome window is separate from your usual Chrome.
2. Press **Refresh categories** for the same platform. It takes about a minute. Claude can only choose a category from this list, and Listly does not publish on Kleinanzeigen without one. Listly opens the category pages by itself here; see [the rules](#the-rules-of-the-platforms).
3. Enter your **Postal code** for the Kleinanzeigen form.
4. Leave **Stop before submitting** on. Then nothing goes online until you press the button on the platform.

### 1. Add the product

Press **New product** and drop in the photos. Under **Notes for Claude**, write what the photos do not show: size, age, stains, what is missing. Press **Create product**.

### 2. Get the text

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/product-dark.png">
  <img alt="A product with its photos, text and the Publish buttons" src="docs/screenshots/product-light.png">
</picture>

1. Press **Prepare for claude.ai**, then **Copy the prompt**.
2. Press **Open claude.ai** and paste the prompt into a new chat.
3. Press **Open photo folder** and drag the photos from it into the chat. Send the message.
4. Copy the whole answer, paste it into **Claude's JSON answer** and press **Apply the answer**. The answer looks like code. That is fine.
5. Read everything and correct it. Claude can be wrong about the brand, the material, the condition or the price, and you are responsible for your ad.

The prompt is written for private sellers. It asks for the sentence "Privatverkauf, keine Garantie, keine Rücknahme." at the end. **If you sell as a business, switch off "I sell privately" in Settings** before you prepare the prompt. The sentence is then left out. Add what the law requires of you yourself. Kleinanzeigen does not allow a private account for business sales.

To write the text yourself, skip these steps and fill in the fields. For Kleinanzeigen you still need a category, which comes from Claude's answer.

### 3. Publish

1. Press **Publish** next to Kleinanzeigen or Vinted. Chrome opens and Listly fills in the form. Do not click in that window until Listly says it is your turn.
2. Check the form and fill in what is missing. On Vinted that is the category, size, condition, brand and colour. Vinted may suggest some of them by itself and can be wrong, for example with the brand, so check each one.
3. Press the publish button on the platform. Listly notices that the ad is online and saves the link.

If you close the tab without publishing, or Listly is not sure, the product shows **check by hand**. Look on the platform, then answer **It is online** or **It is not online**.

Listly handles one product at a time. Leave a few minutes between two listings.

### 4. Record the sale

Press **Sold**, enter the price you really got and press **Save**. If the product is on Kleinanzeigen, **Delete the ad on Kleinanzeigen** is switched on in this dialog: Listly then deletes the ad, and that cannot be undone. Switch it off if you want to do it yourself. Remove a Vinted listing on Vinted, then press **Taken down** in Listly.

The **Sales** page adds up your sales per month and year.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/sales-dark.png">
  <img alt="The sales page with totals per month" src="docs/screenshots/sales-light.png">
</picture>

## The rules of the platforms

We read both terms on 1 January 2027. They can change, so read them yourself. This is not legal advice.

**Vinted** forbids external software tools, including bots, when you use the platform, unless Vinted has approved, offered or otherwise allowed them ([terms, section 6](https://www.vinted.de/terms-and-conditions)). Listly has no such permission. Pressing the last button yourself does not change that, because Listly still fills in the form.

**Kleinanzeigen** forbids crawlers and "other automated mechanisms" to access its services and collect content without its express written consent ([terms, § 5, in German](https://themen.kleinanzeigen.de/nutzungsbedingungen/)). Listly has no such consent. Whether the rule covers filling in and deleting your own ads is unclear. **Refresh categories** and **Ads** read pages automatically, which is closer to what the rule describes.

Both can delete ads or block accounts, for a time or for good. **Using Listly can get your account restricted, and nobody here can get it back for you.** Whether you take that risk is your decision. If you depend on an account, ask the platform first or do not use Listly with it.

Two functions do more without you:

- **Stop before submitting**, when you switch it off: Listly then presses the publish button itself.
- **Ads**: it lists all ads of your Kleinanzeigen account, also those made without Listly, and deletes the ones you choose, one after another. You can choose all of them. **Deleted ads cannot be restored**, and many deletions in a row are easy to notice. Check the list before you confirm. **Stop** ends the run after the current ad.

Use only your own accounts, and do not share a sign-in. Both platforms require you to keep your password secret.

## Your data

With **On this computer**, products, photos, sales, settings and sign-ins are in one folder:

| System | Folder | How to open it |
|---|---|---|
| Mac | `~/Library/Application Support/Listly` | In Finder: **Go**, **Go to Folder**, paste the path |
| Windows | `%LOCALAPPDATA%\Listly` | Press `Windows+R`, paste the path |

With **In Notion**, products, photos and sales are in your Notion workspace. The folder then holds settings, sign-ins, the Notion token and copies of photos.

Listly has no telemetry and sends nothing to its developers. It connects to Kleinanzeigen and Vinted through Chrome, and to Notion if you chose it. What you paste into claude.ai goes to Anthropic, including the photos. Listly removes the location from photos when you add them.

GitHub counts how often the zip files are downloaded. The number at the top comes from there. It counts downloads, and one person can download several times.

### Back up

Stop Listly first. Then copy the **whole** `Listly` folder from the table to another disk. A copy of `listly.db` alone is not enough: recent changes can be in the files next to it, and the photos are in their own folder. To go back to a backup, stop Listly and replace the folder with the copy.

Keep the copy private: it contains your sign-ins to the platforms. For products in Notion, also [export the database](docs/notion.md#back-up).

### Update

1. Stop Listly. Making a backup first is a good idea.
2. Download the new version and unpack it.
3. Delete the old program folder and use the new one. The warning at the first start comes again.

Your products stay, because they are in the data folder from the table and not in the program folder. Listly does not look for updates. To hear about new versions, sign in to GitHub and choose **Watch**, **Custom**, **Releases** on this page.

### Delete a product

A product you delete in Listly disappears from the list, and Listly has no way to bring it back. With **On this computer**, its data and photos still stay in the data folder. Only deleting that folder removes them from the disk. With **In Notion**, deleted products go to the trash in Notion.

### Remove everything

Stop Listly, then delete the program folder and the `Listly` data folder from the table. **The second one deletes all products, photos and sales on this computer for good.** Your ads on the platforms stay online. Products in Notion stay there until you delete the database, and you should also delete the connection in Notion.

## When something goes wrong

| What you see | What to do |
|---|---|
| The Mac says it cannot check the file, and there is no **Open Anyway** | Double-click the start file again, then look in **Privacy & Security** within an hour |
| The text window closes right away on Windows | Check that you extracted the zip first. See [Listly on Windows](docs/windows.md) |
| The page cannot be reached | Is the text window still open? If not, start Listly again |
| `Another Listly is running` | Close the text window of the other Listly, for example of the old version after an update. It can also belong to another user who is signed in on this computer |
| `Port 4310 is already in use` | Another program uses this address, or Listly is still running. Close other Listly windows or restart the computer |
| `Google Chrome is not installed` | Install [Google Chrome](https://www.google.com/chrome/) |
| `Close the Listly Chrome window and try again` | Close the Chrome window that Listly opened |
| `Sign in to ... in Settings first` | The platform signed you out. Sign in again in **Settings** |
| `Before publishing, this product needs: ...` | Fill in what it names. For a category: **Refresh categories**, prepare a new prompt and apply the new answer |
| `The form already contained photos from an earlier try` | Remove the photos of the unfinished ad on the platform, then publish again |
| `The settings file is damaged` | Open **Settings**, check every value and save |
| A captcha or a code | Answer it yourself in the Chrome window. Listly does not solve them |

Something else? [Search the issues](https://github.com/dpaguba/listly/issues) or [report a problem](https://github.com/dpaguba/listly/issues/new/choose), in English or German. You need a free GitHub account. Issues are public, so never post passwords, tokens, buyers' names or screenshots that show your account.

### Check the download

This is optional. Open `SHA256SUMS.txt` from the release and compare its line for your file with the output of this command, using the name of your file:

Mac, in Terminal:

```
shasum -a 256 ~/Downloads/Listly-<version>-macos-arm64.zip
```

Windows, in Command Prompt:

```
certutil -hashfile "%USERPROFILE%\Downloads\Listly-<version>-windows-x64.zip" SHA256
```

The same value means that the file is the one from the release page.

## Run from source

For developers. You need Node.js 22.13 or newer, Git and Google Chrome.

```
git clone https://github.com/dpaguba/listly.git
cd listly
npm ci
npm start
```

Then open <http://127.0.0.1:4310>. In a clone, the data is kept inside the repository folder, in `data/` and `browser-profiles/`. Everything else is in [docs/development.md](docs/development.md).

## Contribute

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Questions fit best in [Discussions](https://github.com/dpaguba/listly/discussions). Report security problems [privately](SECURITY.md).

## License

[AGPL-3.0-only](LICENSE). You may use, change and share Listly. If you share a changed version or let others use it over a network, you must offer them its source code under the same license. Listly comes without any warranty.

Kleinanzeigen, Vinted, Claude, Notion and Google Chrome are names of their owners.
