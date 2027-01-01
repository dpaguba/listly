// The whole start of Listly. What reaches outside is handed in, so that the tests can replace it.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import open from "open";
import { createApp } from "./app.js";
import { createBrowser } from "./browser/context.js";
import { createSessions } from "./browser/sessions.js";
import { DIRS, loadConfig, ROOT, SETTINGS_FILE, STORAGE_FILE } from "./config.js";
import { createDeletion } from "./deletion.js";
import { createProductEvents } from "./events.js";
import { createFrontDoor, type Listly } from "./front-door.js";
import { messageFor } from "./messages.js";
import type { ProductStore } from "./model.js";
import { checkSchema } from "./notion/check-schema.js";
import { RequestQueue } from "./notion/queue.js";
import { NotionStore } from "./notion/store.js";
import { OneAtATime } from "./one-at-a-time.js";
import { createPhotoCache } from "./photo-cache.js";
import { normalizePhoto } from "./photos.js";
import { createProductList } from "./product-list.js";
import { createPublisher } from "./publish.js";
import { runServer } from "./run-server.js";
import { createSettings } from "./settings.js";
import { createSetup, type SetupApi } from "./setup.js";
import { fetchPhoto } from "./sqlite/fetch-photo.js";
import { readStorage, writeStorage, type Storage } from "./storage.js";

/** The port is also in frontend/vite.config.ts. */
const DEV_ORIGINS = ["http://127.0.0.1:5183", "http://localhost:5183"];

export interface StartOptions {
  /** The page may also come from the Vite dev server. */
  dev: boolean;
  openPage(url: string): Promise<unknown>;
  connect(token: string): SetupApi;
  openLocalStore(dir: string): ProductStore & { close(): void };
}

/** Runs Listly until it is stopped. What goes wrong is told in the terminal and in the exit code. */
export async function start(options: StartOptions): Promise<void> {
  try {
    await run(options);
  } catch (error) {
    console.error(messageFor(error as Error));
    process.exitCode = 1;
  }
}

async function run({ dev, openPage, connect, openLocalStore }: StartOptions): Promise<void> {
  const config = loadConfig();
  const { port } = config;
  const own = `http://127.0.0.1:${port}`;
  const address = dev ? DEV_ORIGINS[0]! : own;
  const frontend = dev ? null : DIRS.frontend;
  const devOrigins = dev ? DEV_ORIGINS : [];
  const instance = await instanceHere();

  const show = () =>
    openPage(address).catch(() => console.error(`Could not open the browser. Open this address yourself: ${address}`));
  /** For a second start by double click: shows the Listly that is running already. */
  const showRunning = async () => {
    const found = config.openPage ? await instanceAt(own) : null;
    if (!found) return false;
    if (found !== instance) {
      throw new Error(
        "Another Listly is running: one of another version, or that of another user of this computer. " +
          "Stop it first, then start this one again.",
      );
    }
    console.log(`Listly is already running: ${address}`);
    await show();
    return true;
  };
  if (await showRunning()) return;

  const storage = config.storage ?? (await readStorage(STORAGE_FILE));
  if (storage?.kind === "notion") {
    const { notionToken, dataSourceId } = storage;
    const advice = config.storage ? undefined : adviceForFile();
    await checkSchema({ api: connect(notionToken), dataSourceId, queue: new RequestQueue(), advice });
  }

  function openStore(chosen: Storage) {
    if (chosen.kind === "local") {
      const store = openLocalStore(DIRS.products);
      return { store, fetch: fetchPhoto, close: () => store.close() };
    }
    const { notionToken, dataSourceId } = chosen;
    return {
      store: new NotionStore({ api: connect(notionToken), dataSourceId, queue: new RequestQueue() }),
      fetch,
      close: () => {},
    };
  }

  function openListly(chosen: Storage): Listly {
    const source = openStore(chosen);
    const { user } = chosen;
    const products = createProductList(source.store);
    // Its reads always go to the storage. Only the page gets the list kept in memory.
    const { store } = products;
    const photoCache = createPhotoCache({ dir: DIRS.photoCache, store, fetch: source.fetch });
    const settings = createSettings(SETTINGS_FILE);
    const events = createProductEvents();
    const browser = createBrowser({ profilesDir: DIRS.browserProfiles });
    const work = new OneAtATime();
    const publisher = createPublisher({ store, photoCache, settings, browser, events, user, work });
    const deletion = createDeletion({ store, browser, work, events });
    const app = createApp({
      store,
      products,
      photoCache,
      normalizePhoto,
      settings,
      publisher,
      sessions: createSessions({ browser, work, categoriesDir: DIRS.categories }),
      deletion,
      events,
      openFolder: open,
      dirs: { ...DIRS, frontend },
      port,
      user,
      storage: chosen.kind,
      devOrigins,
    });
    return {
      app,
      deletion,
      publisher,
      recover() {
        publisher.recover().catch((error: Error) => {
          console.error(
            `Could not check for an interrupted publish: ${messageFor(error)}\n` +
              "Such a product stays blocked until the next start, or until you release it on its page.",
          );
        });
      },
      close: source.close,
    };
  }

  const door = createFrontDoor({
    port,
    instance,
    devOrigins,
    frontend,
    setup: createSetup(connect),
    save: (chosen) => writeStorage(STORAGE_FILE, chosen),
    open: openListly,
  });
  // Only then is all work that uses the storage done.
  process.once("exit", () => door.running()?.close());

  runServer({
    app: door.app,
    port,
    running: door.running,
    onListening() {
      // Only now: a second Listly by mistake stops at the port, before it touches the products or the
      // claims of the first.
      if (storage) door.start(storage);
      console.log(`Listly is running: ${address}`);
      if (config.openPage) void show();
    },
    onPortTaken: showRunning,
  });
}

function adviceForFile() {
  const again = `To set Listly up again, delete ${STORAGE_FILE} and start it once more.`;
  return {
    token: again,
    database: `Check in Notion that your connection still has access to it. ${again}`,
    columns: "Rename them back or change their type in Notion, then start Listly again.",
  };
}

/** Without the path itself, as every program on this computer can ask for it. */
async function instanceHere(): Promise<string> {
  const { version } = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  return createHash("sha256").update(`${version}\n${DIRS.data}`).digest("hex");
}

/** Null when the program at this address is no Listly. */
async function instanceAt(address: string): Promise<string | null> {
  try {
    const response = await fetch(`${address}/api/setup`, { signal: AbortSignal.timeout(3_000) });
    const answer = (await response.json()) as { needed?: unknown; instance?: unknown } | null;
    return typeof answer?.needed === "boolean" ? String(answer.instance) : null;
  } catch {
    return null;
  }
}
