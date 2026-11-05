import { APIErrorCode, isNotionClientError, type GetDataSourceResponse } from "@notionhq/client";
import type { RequestQueue } from "./queue.js";
import { databaseProperties } from "./schema.js";
import type { NotionApi } from "./store.js";

/** Throws unless the database has every column Listly uses, with the right type. The message names
 * all that differ. Extra columns are fine. */
export async function checkSchema(options: {
  api: Pick<NotionApi, "dataSources">;
  dataSourceId: string;
  queue: RequestQueue;
}): Promise<void> {
  const { properties } = await options.queue
    .read(() => options.api.dataSources.retrieve({ data_source_id: options.dataSourceId }))
    .catch(explain);
  const problems = Object.entries(databaseProperties()).flatMap(([name, config]) => {
    const expected = Object.keys(config)[0]!;
    const actual = properties[name]?.type;
    if (actual === expected) return [];
    return [actual ? `"${name}" has the type ${actual}, expected ${expected}` : `"${name}" is missing`];
  });
  if (problems.length === 0) return;
  throw new Error(
    `The Notion database does not have the columns Listly needs:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n` +
      "Rename them back or change their type in Notion, then start Listly again.",
  );
}

function explain(error: unknown): GetDataSourceResponse {
  if (isNotionClientError(error)) {
    if (error.code === APIErrorCode.ObjectNotFound) {
      throw new Error(
        "Notion cannot find the database. Check NOTION_DATA_SOURCE_ID in .env, and that the database is shared with your Notion integration.",
      );
    }
    if (error.code === APIErrorCode.Unauthorized) {
      throw new Error("Notion does not accept the token. Check NOTION_TOKEN in .env.");
    }
  }
  throw error;
}
