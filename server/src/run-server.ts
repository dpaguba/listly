import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import type { Listly } from "./front-door.js";
import { messageFor } from "./messages.js";
import { onStopSignal } from "./stop-signal.js";

export interface RunServerOptions {
  app: Hono;
  port: number;
  /** What has to be finished before the process ends. Null while there is no storage yet. */
  running(): Pick<Listly, "deletion" | "publisher"> | null;
  /** An error thrown here ends the server again. */
  onListening(): void;
  /** Another program has the port. True when that was dealt with and is no error. */
  onPortTaken?(): Promise<boolean>;
}

/** Serves the app until the process is told to stop. */
export function runServer({ app, port, running, onListening, onPortTaken }: RunServerOptions): void {
  const close = () => {
    server.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
  };
  const fail = (text: string) => {
    console.error(text);
    process.exitCode = 1;
  };

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, () => {
    try {
      onListening();
    } catch (error) {
      fail(messageFor(error as Error));
      close();
    }
  });
  server.on("error", async (error: NodeJS.ErrnoException) => {
    if (error.code !== "EADDRINUSE") return fail(error.message);
    try {
      if (await onPortTaken?.()) return;
    } catch (taken) {
      return fail(messageFor(taken as Error));
    }
    fail(
      `Port ${port} is already in use. Listly may already be running: http://127.0.0.1:${port}\n` +
        "Otherwise close the program that uses it, or restart the computer. In a clone, LISTLY_PORT in .env sets another port.",
    );
  });

  // The process ends by itself once the browser is closed and every save is through.
  onStopSignal(async () => {
    close();
    const work = running();
    if (!work) return;
    const { deletion, publisher } = work;
    if (["running", "removing"].includes(deletion.state().phase)) console.log("An ad that is being deleted is finished first.");
    await deletion.shutdown();
    await publisher.stop();
  });
}
