import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import type { Deletion } from "./deletion.js";
import type { Publisher } from "./publish.js";
import { onStopSignal } from "./stop-signal.js";

export interface RunServerOptions {
  app: Hono;
  port: number;
  deletion: Pick<Deletion, "state" | "shutdown">;
  publisher: Pick<Publisher, "stop">;
  onListening(): void;
}

/** Serves the app until the process is told to stop. */
export function runServer({ app, port, deletion, publisher, onListening }: RunServerOptions): void {
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, onListening);
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${port} is already in use. Listly may already be running: http://127.0.0.1:${port}\nOtherwise set another LISTLY_PORT in .env.`
        : error.message,
    );
    process.exitCode = 1;
  });

  // The process ends by itself once the browser is closed and every save has reached Notion.
  onStopSignal(async () => {
    server.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
    if (["running", "removing"].includes(deletion.state().phase)) console.log("An ad that is being deleted is finished first.");
    await deletion.shutdown();
    await publisher.stop();
  });
}
