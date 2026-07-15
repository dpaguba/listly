// Deletes all ads of the shared Kleinanzeigen account, after showing them and asking for their number.
// Usage: npm run delete:ka
import { createBrowser } from "../src/browser/context.js";
import { DIRS, loadEnv, requireEnv } from "../src/config.js";
import { askInTerminal, deleteInTerminal, stopOnSignal } from "../src/delete-in-terminal.js";
import { createDeletion } from "../src/deletion.js";
import { messageFor } from "../src/messages.js";
import { checkSchema } from "../src/notion/check-schema.js";
import { RequestQueue } from "../src/notion/queue.js";
import { createNotionApi, NotionStore } from "../src/notion/store.js";
import { OneAtATime } from "../src/one-at-a-time.js";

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
  const stopped = stopOnSignal(deletion, console.log);
  if (interactive && args.length === 0) await checkSchema(notion);
  const ask = (question: string) => askInTerminal(question, stopped);
  const done = await deleteInTerminal({ args, interactive, deletion, ask, print: console.log });
  if (!done) process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error(messageFor(error));
  process.exitCode = 1;
});
