// Stands for src/index.ts: the same server, but it deletes from a fake account right away.
import { Hono } from "hono";
import { runServer } from "../../src/run-server.js";
import { deletion } from "./slow-deletion.js";

runServer({
  app: new Hono(),
  port: 0,
  running: () => ({ deletion, publisher: { stop: async () => console.log("publisher stopped") } }),
  async onListening() {
    await deletion.load();
    await deletion.finished();
    await deletion.start(3, ["11", "22", "33"], ["11", "22", "33"]);
  },
});
