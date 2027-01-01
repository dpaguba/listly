# Listly 1.0.1

Listly helps you sell used things on Kleinanzeigen and Vinted: it keeps your products and photos, prepares a prompt for the German text, fills in the listing forms in Google Chrome and records your sales. It is free and runs on your own computer.

Listly is unofficial and not affiliated with Kleinanzeigen or Vinted. **Using it can get your account there restricted.** Vinted forbids external software tools without its permission, and the terms of Kleinanzeigen restrict automated access. Read [the rules of the platforms](https://github.com/dpaguba/listly#the-rules-of-the-platforms) and decide for yourself.

## Fixed in 1.0.1

- A change made while Listly fills in the form is no longer ignored: if the price, text, photos or settings changed, nothing is submitted. Switching on "Stop before submitting" at that moment works too.
- The price type for Kleinanzeigen is now shown on the product page and can be changed there. A product with a price is no longer published as "Zu verschenken".
- **Select sold** on the Ads page no longer picks another ad that only has the same title as a sold product.
- A product without a title is no longer published under an earlier one.
- More ways to write "no shipping" are understood, such as "Versand nicht möglich".

To update, stop Listly, unpack the new zip and start it from there. Your products and settings stay.

## Download

You need macOS 13.5 or newer, or Windows 10 or 11, and [Google Chrome](https://www.google.com/chrome/). Under **Assets** below, choose:

| Your computer | File |
|---|---|
| Mac with an Apple chip (M1 or newer) | `Listly-1.0.1-macos-arm64.zip` |
| Mac with an Intel processor | `Listly-1.0.1-macos-x64.zip` |
| Windows with an Intel or AMD processor | `Listly-1.0.1-windows-x64.zip` |

"Source code" is for developers.

## First start

The files are not signed, so your computer warns you. Continue only if you downloaded them from this page and trust it.

**Mac**

1. Unpack the zip and double-click **Start Listly.command**. macOS blocks it. Close the message.
2. Open **System Settings**, **Privacy & Security**, scroll down to **Security** and click **Open Anyway**.
3. Confirm, with the password of your Mac if it asks.

**Windows**

1. Right-click the zip and choose **Extract All**.
2. In the new folder, double-click **Start Listly.cmd**.
3. If "Windows protected your PC" appears, click **More info**, then **Run anyway**. On computers with Smart App Control, Listly may not start.

Listly opens in your browser. Type your name, choose **On this computer** and continue with [your first listing](https://github.com/dpaguba/listly#your-first-listing).

## What it can do

- Products with up to 20 photos each, including HEIC from an iPhone
- German texts through your own claude.ai chat: you copy the prompt and photos there and paste the answer back
- The Kleinanzeigen form filled in with category and details
- The Vinted form filled in with photos, title, description and price
- Sales with totals per month and year
- Deleting chosen ads of your Kleinanzeigen account
- Products kept on your computer, or in Notion if two people share a list

You press the publish button yourself, unless you change that in **Settings**.

## Good to know

- On Vinted you choose the category, size, condition, brand and colour yourself. Vinted may suggest some of them and can be wrong, so check each one.
- Deleted ads cannot be restored, and Listly has no way to bring back a deleted product.
- The prompt is for private sellers and asks for "Privatverkauf, keine Garantie, keine Rücknahme." at the end. If you sell as a business, switch off "I sell privately" in **Settings**, and the sentence is left out.
- Products cannot be moved between this computer and Notion.
- On Windows, Listly has so far only been tested automatically, without the real platforms.
- The platforms can change their forms at any time. Filling in may then fail until there is an update.

Listly sends no usage data. GitHub counts the downloads of these files.

Problems and ideas: [open an issue](https://github.com/dpaguba/listly/issues/new/choose), in English or German. Please post no passwords, tokens or account data there.
