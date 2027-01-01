// The first screen: checks what the person chose and makes the storage out of it. Nothing is saved here.
import { APIErrorCode, ClientErrorCode, isFullDatabase, isNotionClientError } from "@notionhq/client";
import { z } from "zod";
import { messageFor } from "./messages.js";
import { checkSchema } from "./notion/check-schema.js";
import { createDatabase, type DatabasesApi } from "./notion/create-database.js";
import { RequestQueue } from "./notion/queue.js";
import type { NotionApi } from "./notion/store.js";
import type { Storage } from "./storage.js";

export type SetupApi = NotionApi & DatabasesApi;

/** The choice cannot be used as it is. The text is for the person. */
export class SetupError extends Error {}

const NOT_SHARED = "Check the link, and that you added your connection to it in Notion.";
const ADVICE = {
  token: "Copy it again from your connection.",
  database: NOT_SHARED,
  columns: "Rename them back or change their type in Notion, then try again. Or let Listly create a new database.",
};

const name = z
  .string({ message: "Enter your name." })
  .trim()
  .min(1, "Enter your name.")
  .max(100, "Enter a shorter name.")
  .regex(/^[^\r\n]*$/, "Enter your name on one line.");
const token = z
  .string({ message: "Enter the token of your Notion connection." })
  .trim()
  .min(1, "Enter the token of your Notion connection.")
  .regex(/^[\w-]*$/, "This is not a Notion token. Copy it again from your connection.");
const link = (message: string) =>
  z.string().transform((text, context) => {
    const id = notionId(text);
    if (!id) context.addIssue({ code: "custom", message });
    return id ?? "";
  });

const LocalSchema = z.object({ kind: z.literal("local"), user: name });
const NotionSchema = z.object({
  kind: z.literal("notion"),
  user: name,
  token,
  page: link("This is not a link to a Notion page. Open the page in Notion and copy its link.").optional(),
  dataSourceId: link("This is not a link to a Notion database. Open the database in Notion and copy its link.").optional(),
});

/** The ID of the page or database that a link or the ID itself names, or null. */
export function notionId(text: string): string | null {
  const [address = "", query] = text.trim().split("#")[0]!.split("?");
  // A page opened over a list stands in the query, and the address is that of the list.
  const named = new URLSearchParams(query).get("p") ?? address.replace(/\/+$/, "");
  const match = /(?:^|[/-])([\da-f]{8})-?([\da-f]{4})-?([\da-f]{4})-?([\da-f]{4})-?([\da-f]{12})$/i.exec(named);
  return match && match.slice(1).join("-").toLowerCase();
}

/** Turns a request of the first screen into a storage that was seen to work. */
export function createSetup(connect: (token: string) => SetupApi): (request: unknown) => Promise<Storage> {
  /** Kept in case the choice cannot be saved: another try must not create a second database. */
  let created: { token: string; page: string; dataSourceId: string } | null = null;

  async function createOnce(api: SetupApi, queue: RequestQueue, token: string, page: string): Promise<string> {
    if (created?.token !== token || created.page !== page) {
      created = { token, page, dataSourceId: await queue.run(() => createDatabase(api, page)) };
    }
    return created.dataSourceId;
  }

  return async (request) => {
    const kind = (request as { kind?: unknown } | null)?.kind;
    if (kind === "local") return check(LocalSchema, request);
    if (kind !== "notion") throw new SetupError("Choose where your products should be kept.");

    const { user, token, page, dataSourceId } = check(NotionSchema, request);
    if (!dataSourceId && !page) throw new SetupError("Enter the link to the page or to the database.");
    const api = connect(token);
    const queue = new RequestQueue();
    try {
      const found = dataSourceId ? await findDataSource(api, queue, dataSourceId) : await createOnce(api, queue, token, page!);
      return { kind, user, notionToken: token, dataSourceId: found };
    } catch (error) {
      if (error instanceof SetupError) throw error;
      throw new SetupError(explain(error as Error, dataSourceId ? "database" : "page"));
    }
  };
}

/** Takes the ID of a database too, because that is what its link contains. */
async function findDataSource(api: SetupApi, queue: RequestQueue, id: string): Promise<string> {
  const isSource = await queue
    .read(() => api.dataSources.retrieve({ data_source_id: id }))
    .then(() => true)
    .catch((error: unknown) => {
      if (hasCode(error, APIErrorCode.ObjectNotFound, APIErrorCode.ValidationError)) return false;
      throw error;
    });
  let dataSourceId = id;
  if (!isSource) {
    const database = await queue.read(() => api.databases.retrieve({ database_id: id }));
    const sources = isFullDatabase(database) ? database.data_sources : [];
    if (sources.length === 0) throw new SetupError("The connection may not read this database. Turn on Read content for it in Notion.");
    if (sources.length > 1) {
      throw new SetupError("This database has several data sources. In its settings in Notion, copy the ID of the one for Listly and enter it here.");
    }
    dataSourceId = sources[0]!.id;
  }
  await checkSchema({ api, dataSourceId, queue, advice: ADVICE });
  return dataSourceId;
}

function explain(error: Error, what: "page" | "database"): string {
  if (!isNotionClientError(error)) return messageFor(error);
  switch (error.code) {
    case APIErrorCode.Unauthorized:
      return `Notion does not accept the token. ${ADVICE.token}`;
    case APIErrorCode.ObjectNotFound:
      return `Notion cannot find the ${what}. ${NOT_SHARED}`;
    case APIErrorCode.RestrictedResource:
      return "The connection may not do this. Turn on Read content, Update content and Insert content for it in Notion.";
    case APIErrorCode.ValidationError:
      return what === "page"
        ? "Notion cannot create a database there. Use the link to a normal page, not to a database."
        : "Notion does not know this as a database. Open the database in Notion and copy its link.";
    case ClientErrorCode.RequestTimeout:
      return what === "page"
        ? "Notion did not answer in time. Look at the page in Notion first: if there is a Listly database by now, use it as an existing one."
        : "Notion did not answer in time. Try again.";
    default:
      return `Notion could not do this right now (${error.code}). Try again in a minute.`;
  }
}

function hasCode(error: unknown, ...codes: string[]): boolean {
  return isNotionClientError(error) && codes.includes(error.code);
}

/** Only the texts above, as those of Zod can quote what was entered. */
function check<T extends z.ZodTypeAny>(schema: T, request: unknown): z.infer<T> {
  const result = schema.safeParse(request);
  if (result.success) return result.data;
  throw new SetupError(result.error.issues[0]!.message);
}
