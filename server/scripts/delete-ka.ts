// Deletes all ads of the shared Kleinanzeigen account, after showing them and asking for their number.
// Usage: npm run delete:ka
import { createInterface } from "node:readline/promises";
import { createBrowser } from "../src/browser/context.js";
import { DIRS, loadEnv, requireEnv } from "../src/config.js";
import { deleteInTerminal } from "../src/delete-in-terminal.js";
import { createDeletion } from "../src/deletion.js";
import { messageFor } from "../src/messages.js";
import { checkSchema } from "../src/notion/check-schema.js";
import { RequestQueue } from "../src/notion/queue.js";
import { createNotionApi, NotionStore } from "../src/notion/store.js";
import { OneAtATime } from "../src/one-at-a-time.js";

/** Ctrl+C or a closed input counts as no answer. */
async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<string>((resolve) => terminal.once("close", () => resolve("")));
  try {
    return await Promise.race([terminal.question(question), closed]);
  } finally {
    terminal.close();
  }
}

async function main(args: string[]): Promise<void> {
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  loadEnv();
  const notion = {
    api: createNotionApi(requireEnv("NOTION_TOKEN")),
    dataSourceId: requireEnv("NOTION_DATA_SOURCE_ID"),
    queue: new RequestQueue(),
  };
  const deletion = createDeletion({
    store: new NotionStore(notion),
    // It cannot open the profile while a running Listly uses it.
    browser: createBrowser({ profilesDir: DIRS.browserProfiles }),
    work: new OneAtATime(),
    events: { emit: () => {} },
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      console.log("\nStopping. An ad that is being deleted is finished first.");
      void deletion.shutdown();
    });
  }
  if (interactive && args.length === 0) await checkSchema(notion);
  const done = await deleteInTerminal({ args, interactive, deletion, ask, print: console.log });
  if (!done) process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error(messageFor(error));
  process.exitCode = 1;
});
