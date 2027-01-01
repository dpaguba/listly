import { APIErrorCode, isNotionClientError, type GetDataSourceResponse } from "@notionhq/client";
import type { RequestQueue } from "./queue.js";
import { databaseProperties } from "./schema.js";
import type { NotionApi } from "./store.js";

/** What the person should do about it. */
export interface Advice {
  token: string;
  database: string;
  columns: string;
}

const FOR_ENV: Advice = {
  token: "Check NOTION_TOKEN in .env.",
  database: "Check NOTION_DATA_SOURCE_ID in .env, and that the database is shared with your Notion integration.",
  columns: "Rename them back or change their type in Notion, then start Listly again.",
};

/** Throws unless the database has every column Listly uses, with the right type. The message names
 * all that differ. Extra columns are fine. */
export async function checkSchema(options: {
  api: Pick<NotionApi, "dataSources">;
  dataSourceId: string;
  queue: RequestQueue;
  advice?: Advice;
}): Promise<void> {
  const { advice = FOR_ENV } = options;
  const { properties } = await options.queue
    .read(() => options.api.dataSources.retrieve({ data_source_id: options.dataSourceId }))
    .catch((error: unknown) => explain(error, advice));
  const problems = Object.entries(databaseProperties()).flatMap(([name, config]) => {
    const expected = Object.keys(config)[0]!;
    const actual = properties[name]?.type;
    if (actual === expected) return [];
    return [actual ? `"${name}" has the type ${actual}, expected ${expected}` : `"${name}" is missing`];
  });
  if (problems.length === 0) return;
  throw new Error(
    `The Notion database does not have the columns Listly needs:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n` +
      advice.columns,
  );
}

function explain(error: unknown, advice: Advice): GetDataSourceResponse {
  if (isNotionClientError(error)) {
    if (error.code === APIErrorCode.ObjectNotFound) {
      throw new Error(`Notion cannot find the database. ${advice.database}`);
    }
    if (error.code === APIErrorCode.Unauthorized) {
      throw new Error(`Notion does not accept the token. ${advice.token}`);
    }
  }
  throw error;
}
