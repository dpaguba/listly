// Stands in front of the app. Without a storage it serves the first screen, and once one is chosen it
// hands everything to the app, without a restart.
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ownPageOnly, readJson, servePage } from "./app.js";
import type { Deletion } from "./deletion.js";
import { messageFor } from "./messages.js";
import type { Publisher } from "./publish.js";
import { SetupError } from "./setup.js";
import type { Storage } from "./storage.js";

/** Everything that works on one storage. */
export interface Listly {
  app: Hono;
  deletion: Pick<Deletion, "state" | "shutdown">;
  publisher: Pick<Publisher, "stop">;
  /** Settles what an earlier run left behind. Reports its own errors. */
  recover(): void;
  /** Releases the storage. Nothing may use it any more. */
  close(): void;
}

export interface FrontDoorDeps {
  port: number;
  /** Tells this Listly from one of another version or another person. */
  instance: string;
  devOrigins: string[];
  /** The built page. Without it only the API is served. */
  frontend: string | null;
  setup(request: unknown): Promise<Storage>;
  save(storage: Storage): Promise<void>;
  open(storage: Storage): Listly;
}

export interface FrontDoor {
  app: Hono;
  /** Opens a storage that was chosen before. */
  start(storage: Storage): void;
  /** Null until there is a storage. */
  running(): Listly | null;
}

const SETUP_PATH = "/api/setup";

export function createFrontDoor({ port, instance, devOrigins, frontend, setup, save, open }: FrontDoorDeps): FrontDoor {
  const app = new Hono();
  let listly: Listly | null = null;
  let choosing = false;

  function use(opened: Listly): void {
    listly = opened;
    opened.recover();
  }

  async function choose(request: unknown): Promise<void> {
    const storage = await setup(request);
    const opened = open(storage);
    try {
      await save(storage);
    } catch (error) {
      opened.close();
      throw error;
    }
    use(opened);
  }

  app.use((c, next) => (listly && c.req.path !== SETUP_PATH ? Promise.resolve(listly.app.fetch(c.req.raw, c.env)) : next()));
  app.use(ownPageOnly(port, devOrigins));
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  app.onError((error, c) => {
    const status = error instanceof HTTPException ? error.status : error instanceof SetupError ? 400 : 500;
    return c.json({ error: messageFor(error) }, status);
  });

  app.get(SETUP_PATH, (c) => c.json({ needed: listly === null, instance }));

  app.post(SETUP_PATH, async (c) => {
    if (listly) throw new HTTPException(409, { message: "Listly is already set up. Reload this page." });
    // Two at once could create two databases.
    if (choosing) throw new HTTPException(409, { message: "Listly is being set up right now. Wait a moment, then reload this page." });
    choosing = true;
    try {
      await choose(await readJson(c));
    } finally {
      choosing = false;
    }
    return c.body(null, 204);
  });

  app.all("/api/*", (c) => c.json({ error: "Listly is not set up yet. Reload this page.", setup: true }, 503));
  if (frontend) servePage(app, frontend);

  return { app, start: (storage) => use(open(storage)), running: () => listly };
}
