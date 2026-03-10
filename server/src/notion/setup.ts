// Creates the Listly database once. Usage: npm run setup:notion -- <parent-page-id>
import { Client, isFullDatabase } from "@notionhq/client";
import { loadEnv, requireEnv } from "../config.js";
import { databaseProperties } from "./schema.js";

async function main(parentId: string | undefined): Promise<void> {
  loadEnv();
  if (process.env.NOTION_DATA_SOURCE_ID?.trim()) {
    throw new Error("NOTION_DATA_SOURCE_ID is already set, so the database exists. Nothing was created.");
  }
  if (!parentId) throw new Error("Usage: npm run setup:notion -- <parent-page-id>");
  const notion = new Client({ auth: requireEnv("NOTION_TOKEN") });
  const database = await notion.databases.create({
    parent: { type: "page_id", page_id: parentId },
    title: [{ type: "text", text: { content: "Listly" } }],
    initial_data_source: { properties: databaseProperties() },
  });
  if (!isFullDatabase(database)) throw new Error(`Notion created database ${database.id} without returning its details`);
  console.log(`NOTION_DATA_SOURCE_ID=${database.data_sources[0]!.id}`);
}

main(process.argv[2]).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
