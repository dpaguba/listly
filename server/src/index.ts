// Starts Listly. With --dev the page may also come from the Vite dev server.
import { Client } from "@notionhq/client";
import open from "open";
import { SqliteStore } from "./sqlite/store.js";
import { start } from "./start.js";

await start({
  dev: process.argv.includes("--dev"),
  openPage: open,
  // Retries are off because the queue does them: a hidden retry would not be counted.
  connect: (auth) => new Client({ auth, retry: false }),
  openLocalStore: (dir) => new SqliteStore({ dir }),
});
