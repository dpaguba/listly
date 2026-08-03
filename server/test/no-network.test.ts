import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

let dir: string;
let server: Server;
let port: number;
let asked: number;
let context: BrowserContext | undefined;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-network-"));
  asked = 0;
  server = createServer((_request, response) => {
    asked += 1;
    response.end("reached");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  await (context?.browser() ?? context)?.close();
  context = undefined;
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

// A host on this computer stands for all of them, so that a missing block does no harm.
it.each<[string, () => Promise<BrowserContext>]>([
  ["launch", async () => (await chromium.launch({ channel: "chrome" })).newContext()],
  ["launchPersistentContext", () => chromium.launchPersistentContext(dir, { channel: "chrome", args: ["--no-first-run"] })],
])("no browser from %s reaches a host", async (_name, open) => {
  context = await open();
  const page = await context.newPage();
  for (const host of ["localhost", "127.0.0.1"]) {
    await expect(page.goto(`http://${host}:${port}/`)).rejects.toThrow("ERR_NAME_NOT_RESOLVED");
  }
  expect(asked).toBe(0);
});

it("is set up once, however often it is loaded", async () => {
  const before = [chromium.launch, chromium.launchPersistentContext, fetch, server.listen];
  vi.resetModules();
  await import("./no-network.js");
  expect([chromium.launch, chromium.launchPersistentContext, fetch, server.listen]).toEqual(before);
});

it("fetch reaches a server of the test itself and nothing else", async () => {
  expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("reached");
  // Also not another program on this computer, such as a running Listly.
  for (const url of ["https://listly.invalid/", "http://127.0.0.1:1/", `http://listly.invalid:${port}/`]) {
    await expect(fetch(url)).rejects.toThrow("Tests must not use the network");
    await expect(fetch(new Request(url))).rejects.toThrow("Tests must not use the network");
  }
});
