import { isFullDatabase, type Client } from "@notionhq/client";
import { databaseProperties } from "./schema.js";

export interface DatabasesApi {
  databases: Pick<Client["databases"], "create" | "retrieve">;
}

/** Creates the Listly database on a page and returns the ID of its data source. */
export async function createDatabase(api: DatabasesApi, pageId: string): Promise<string> {
  const database = await api.databases.create({
    parent: { type: "page_id", page_id: pageId },
    title: [{ type: "text", text: { content: "Listly" } }],
    initial_data_source: { properties: databaseProperties() },
  });
  if (!isFullDatabase(database)) {
    throw new Error("Notion created the database, but the connection may not read it. Turn on Read content for the connection, then use this database as an existing one.");
  }
  return database.data_sources[0]!.id;
}
