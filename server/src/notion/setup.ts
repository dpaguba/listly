// Creates the Listly database once. Usage: npm run setup:notion -- <parent-page-id>
import { Client } from "@notionhq/client";
import { loadEnv, requireEnv } from "../config.js";
import { createDatabase } from "./create-database.js";

async function main(parentId: string | undefined): Promise<void> {
  loadEnv();
  if (process.env.NOTION_DATA_SOURCE_ID?.trim()) {
    throw new Error("NOTION_DATA_SOURCE_ID is already set, so the database exists. Nothing was created.");
  }
  if (!parentId) throw new Error("Usage: npm run setup:notion -- <parent-page-id>");
  const notion = new Client({ auth: requireEnv("NOTION_TOKEN") });
  console.log(`NOTION_DATA_SOURCE_ID=${await createDatabase(notion, parentId)}`);
}

main(process.argv[2]).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
