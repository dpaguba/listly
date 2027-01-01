# Listly with Notion

Choose **In Notion** on Listly's first screen if two people want to work on the same list, each on their own computer. If you work alone, **On this computer** is simpler.

Listly cannot move products between the two.

## Before you start

- You need a [Notion](https://www.notion.com) workspace in which you are an owner. In a workspace you created yourself, you are.
- **Notion's Free plan limits how much you can create**, also through Listly. A workspace with two or more members can create 1,000 blocks. With one member it is 5,000 blocks if the workspace was created on or after 23 November 2026, and unlimited if it is older. Every product uses part of that, and deleting does not give it back. [Notion's explanation](https://developers.notion.com/reference/workspace-block-limits)
- Guests do not count as members. So invite the second person as a guest.

## Set up, first person

1. In Notion, create an empty page called `Listly`.
2. Open Notion's [Developer portal](https://app.notion.com/developers/connections). Under **Developer connections**, select **New connection**. Name it `Listly`, choose **API token** as the authentication method and create it.
3. On the **Configuration** tab, copy the **API token**. The connection needs to read, update and insert content.
4. On the **Content access** tab, press **Edit access** and select your `Listly` page. You can also do it on the page itself: the `•••` menu, **Connections**, **Add connection**.
5. Copy the address of the `Listly` page.
6. Start Listly. On the first screen enter your name, choose **In Notion**, and paste the token and the page link. Listly creates its database on that page.

The token opens everything you gave the connection access to. Treat it like a password. Listly keeps it on your computer, in `storage.json` in [its data folder](../README.md#your-data).

Notion changes its menus now and then. Its own instructions are in [Create an internal connection](https://developers.notion.com/guides/connections-and-tokens/internal-connections).

**Do not rename or remove columns of the database**, and do not change their types. Listly needs them as they are. Extra views are fine.

## Add a second person

The first person:

1. Opens the `Listly` page in Notion and invites the other one as a **guest** with permission to edit.
2. Sends them two values through a password manager or in person:
   - the API token,
   - the data source ID of the database. In Notion, open the database settings, then **Manage data sources**, the `•••` menu of the source and **Copy data source ID**.

The second person installs Listly on their own computer, enters **their own name**, chooses **In Notion** and the existing database, and pastes both values.

**The two names must be different.** Listly uses the name to tell who is publishing a product. With the same name, starting Listly on one computer ends a publish that is running on the other.

**Each person signs in with their own Kleinanzeigen and Vinted account.** Do not share a sign-in: both platforms require you to keep your password secret, and a Kleinanzeigen account cannot be transferred. Agree on who lists which product.

**The person who listed a product on Kleinanzeigen must also delete its ad.** Listly looks only in the account that is signed in on its own computer. If it does not find the ad there, it says so and deletes nothing, and the product stays marked as listed. So when you record a sale of something the other person listed, switch off **Delete the ad on Kleinanzeigen** and tell them. Once the ad is offline, press **Taken down** on the product's page if it is still marked as listed.

## Work together

- A change by the other person appears when you open a page, come back to the window or press the round arrow at the top right.
- If you both change the same field, the later change wins.
- While one of you publishes a product, the other cannot. If "Being published on ... by ..." stays although nobody is working on it, ask the other person, then press **Release**.
- Deleted products go to the trash in Notion.

## Back up

Products, texts, photos and sales are only in Notion. The photos on your computer are temporary copies and not complete.

Open the database in Notion as a full page, in a view without filters. Then open the `•••` menu, **Export**, choose **Markdown & CSV**, include files and export. Open the result once and check that the photos are in it.

## Stop using it

Delete the connection in Notion's Developer portal. The token then stops working on both computers. The database stays in Notion until you delete it.

## Messages

| Message | What to do |
|---|---|
| `Notion does not accept the token` | Copy the token again. If it was replaced or has expired, each computer needs the new one |
| `Notion cannot find the database` | Check that the connection still has access to the `Listly` page |
| `The Notion database does not have the columns Listly needs` | Somebody renamed or changed a column. Change it back as the message says |
| `Could not reach Notion` | Check the internet connection |

Developers can also set these values in a file: [the `.env` setup](development.md#setup-with-env).
