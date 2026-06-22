// Starts Listly. With --dev the page may also come from the Vite dev server.
import { serve } from "@hono/node-server";
import open from "open";
import { createApp } from "./app.js";
import { createBrowser } from "./browser/context.js";
import { createSessions } from "./browser/sessions.js";
import { DIRS, loadConfig, SETTINGS_FILE } from "./config.js";
import { createDeletion } from "./deletion.js";
import { createProductEvents } from "./events.js";
import { messageFor } from "./messages.js";
import { checkSchema } from "./notion/check-schema.js";
import { RequestQueue } from "./notion/queue.js";
import { createNotionApi, NotionStore } from "./notion/store.js";
import { OneAtATime } from "./one-at-a-time.js";
import { createPhotoCache } from "./photo-cache.js";
import { normalizePhoto } from "./photos.js";
import { createPublisher } from "./publish.js";
import { createSettings } from "./settings.js";

/** The port is also in frontend/vite.config.ts. */
const DEV_ORIGINS = ["http://127.0.0.1:5183", "http://localhost:5183"];

async function main(dev: boolean): Promise<void> {
  const { notionToken, dataSourceId, user, port } = loadConfig();
  const notion = { api: createNotionApi(notionToken), dataSourceId, queue: new RequestQueue() };
  await checkSchema(notion);

  const store = new NotionStore(notion);
  const photoCache = createPhotoCache({ dir: DIRS.photoCache, store, fetch });
  const settings = createSettings(SETTINGS_FILE);
  const events = createProductEvents();
  const browser = createBrowser({ profilesDir: DIRS.browserProfiles });
  const work = new OneAtATime();
  const publisher = createPublisher({ store, photoCache, settings, browser, events, user, work });
  const deletion = createDeletion({ store, browser, work, events });
  const app = createApp({
    store,
    photoCache,
    normalizePhoto,
    settings,
    publisher,
    sessions: createSessions({ browser, work, categoriesDir: DIRS.categories }),
    deletion,
    events,
    openFolder: open,
    dirs: dev ? { ...DIRS, frontend: null } : DIRS,
    port,
    user,
    devOrigins: dev ? DEV_ORIGINS : [],
  });

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, () => {
    console.log(`Listly is running: ${dev ? DEV_ORIGINS[0] : `http://127.0.0.1:${port}`}`);
    // Only now: a second Listly by mistake stops at the port, before it touches the claims of the first.
    publisher.recover().catch((error: Error) => {
      console.error(
        `Could not check for an interrupted publish: ${messageFor(error)}\n` +
          "Such a product stays blocked until the next start, or until you release it on its page.",
      );
    });
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${port} is already in use. Listly may already be running: http://127.0.0.1:${port}\nOtherwise set another LISTLY_PORT in .env.`
        : error.message,
    );
    process.exitCode = 1;
  });

  // The process ends by itself once the browser is closed and every save has reached Notion.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close();
      if ("closeAllConnections" in server) server.closeAllConnections();
      if (deletion.state().phase === "running") console.log("An ad that is being deleted is finished first.");
      const stop = deletion.shutdown().then(() => publisher.stop());
      stop.catch((error: Error) => console.error(messageFor(error)));
    });
  }
}

main(process.argv.includes("--dev")).catch((error: Error) => {
  console.error(error.message === "fetch failed" ? "Could not reach Notion. Check the internet connection." : error.message);
  process.exitCode = 1;
});
