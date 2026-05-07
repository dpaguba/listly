// Starts Listly. With --dev the page may also come from the Vite dev server.
import { serve } from "@hono/node-server";
import open from "open";
import { createApp } from "./app.js";
import { DIRS, loadConfig, SETTINGS_FILE } from "./config.js";
import { createProductEvents } from "./events.js";
import { checkSchema } from "./notion/check-schema.js";
import { RequestQueue } from "./notion/queue.js";
import { createNotionApi, NotionStore } from "./notion/store.js";
import { createPhotoCache } from "./photo-cache.js";
import { normalizePhoto } from "./photos.js";
import type { Publisher } from "./publish.js";
import { createSettings } from "./settings.js";

/** The port is also in frontend/vite.config.ts. */
const DEV_ORIGINS = ["http://127.0.0.1:5183", "http://localhost:5183"];

const noPublisher: Publisher = {
  publish: () => Promise.reject(new Error("Publishing comes in a later step")),
  isBusy: () => false,
};

async function main(dev: boolean): Promise<void> {
  const { notionToken, dataSourceId, port } = loadConfig();
  const notion = { api: createNotionApi(notionToken), dataSourceId, queue: new RequestQueue() };
  await checkSchema(notion);

  const store = new NotionStore(notion);
  const app = createApp({
    store,
    photoCache: createPhotoCache({ dir: DIRS.photoCache, store, fetch }),
    normalizePhoto,
    settings: createSettings(SETTINGS_FILE),
    publisher: noPublisher,
    events: createProductEvents(),
    openFolder: open,
    dirs: dev ? { ...DIRS, frontend: null } : DIRS,
    port,
    devOrigins: dev ? DEV_ORIGINS : [],
  });

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, () => {
    console.log(`Listly is running: ${dev ? DEV_ORIGINS[0] : `http://127.0.0.1:${port}`}`);
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${port} is already in use. Listly may already be running: http://127.0.0.1:${port}\nOtherwise set another LISTLY_PORT in .env.`
        : error.message,
    );
    process.exitCode = 1;
  });

  // The process ends by itself once a save that is still running has reached Notion.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close();
      if ("closeAllConnections" in server) server.closeAllConnections();
    });
  }
}

main(process.argv.includes("--dev")).catch((error: Error) => {
  console.error(error.message === "fetch failed" ? "Could not reach Notion. Check the internet connection." : error.message);
  process.exitCode = 1;
});
