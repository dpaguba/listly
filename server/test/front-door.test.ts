import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFrontDoor, type FrontDoor, type Listly } from "../src/front-door.js";
import { SetupError } from "../src/setup.js";
import type { Storage } from "../src/storage.js";

const PORT = 4311;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const LOCAL: Storage = { kind: "local", user: "Alex" };
const TOKEN = "ntn_fake123";

let dir: string;
let door: FrontDoor;
const setup = vi.fn<(request: unknown) => Promise<Storage>>();
const save = vi.fn<(storage: Storage) => Promise<void>>();
const open = vi.fn<(storage: Storage) => Listly>();
const close = vi.fn();
const recover = vi.fn();

beforeEach(async () => {
  vi.resetAllMocks();
  dir = await mkdtemp(path.join(tmpdir(), "listly-door-"));
  await mkdir(path.join(dir, "assets"));
  await writeFile(path.join(dir, "index.html"), "<title>Listly</title>");
  await writeFile(path.join(dir, "assets", "a.js"), "1");
  setup.mockResolvedValue(LOCAL);
  save.mockResolvedValue();
  open.mockImplementation((storage) => ({
    app: new Hono().get("/api/me", (c) => c.json({ user: storage.user })).get("/", (c) => c.text("page of the app")),
    recover,
    close,
  }) as unknown as Listly);
  door = createFrontDoor({ port: PORT, instance: "this one", devOrigins: [], frontend: dir, setup, save, open });
});
afterEach(() => rm(dir, { recursive: true }));

function call(method: string, url: string, json?: unknown, headers: Record<string, string> = {}) {
  return door.app.request(ORIGIN + url, {
    method,
    headers: { Host: `127.0.0.1:${PORT}`, ...(method === "GET" ? {} : { Origin: ORIGIN }), ...headers },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
}
const post = (json: unknown = LOCAL) => call("POST", "/api/setup", json);

describe("before the setup", () => {
  it("tells that it is needed, and refuses the rest of the API", async () => {
    const answer = await call("GET", "/api/setup");
    expect(await answer.json()).toEqual({ needed: true, instance: "this one" });
    expect(answer.headers.get("Cache-Control")).toBe("no-store");
    for (const [method, url] of [["GET", "/api/me"], ["POST", "/api/products"], ["GET", "/api/events"]] as const) {
      const response = await call(method, url, method === "POST" ? {} : undefined);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: expect.any(String), setup: true });
    }
  });

  it("serves the page under every address", async () => {
    for (const url of ["/", "/settings"]) expect(await (await call("GET", url)).text()).toContain("Listly");
    expect((await call("GET", "/assets/a.js")).status).toBe(200);
  });

  it("keeps other sites out", async () => {
    for (const headers of [{ Origin: "http://evil.test" }, { Host: "evil.test" }] as Record<string, string>[]) {
      expect((await call("POST", "/api/setup", LOCAL, headers)).status).toBe(403);
      expect((await call("GET", "/", undefined, headers)).status).toBe(403);
    }
    expect(setup).not.toHaveBeenCalled();
  });
});

describe("the setup", () => {
  it("saves the choice and opens the app without a restart", async () => {
    const response = await post();
    expect(response.status).toBe(204);
    expect(save).toHaveBeenCalledExactlyOnceWith(LOCAL);
    expect(recover).toHaveBeenCalledOnce();
    expect(await (await call("GET", "/api/me")).json()).toEqual({ user: "Alex" });
    expect(await (await call("GET", "/")).text()).toBe("page of the app");
    expect(await (await call("GET", "/api/setup")).json()).toEqual({ needed: false, instance: "this one" });
  });

  it("happens once", async () => {
    await post();
    const again = await post();
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: expect.any(String) });
    expect(setup).toHaveBeenCalledOnce();
  });

  it("saves nothing after a wrong input, and can be tried again", async () => {
    setup.mockRejectedValueOnce(new SetupError("Notion does not accept the token."));
    const response = await post();
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Notion does not accept the token." });
    expect(save).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect((await post()).status).toBe(204);
  });

  it("refuses what is not JSON", async () => {
    const response = await door.app.request(`${ORIGIN}/api/setup`, {
      method: "POST",
      headers: { Host: `127.0.0.1:${PORT}`, Origin: ORIGIN },
      body: TOKEN,
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("fake123");
  });

  it("does not run twice at once", async () => {
    let finish!: (storage: Storage) => void;
    setup.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const first = post();
    const second = await post();
    expect(second.status).toBe(409);
    await vi.waitFor(() => expect(setup).toHaveBeenCalled());
    finish(LOCAL);
    expect((await first).status).toBe(204);
    expect(setup).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
  });

  it("closes the storage again when the choice cannot be saved", async () => {
    save.mockRejectedValueOnce(new Error("disk full"));
    const response = await post();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "disk full" });
    expect(close).toHaveBeenCalledOnce();
    expect(recover).not.toHaveBeenCalled();
    expect(await (await call("GET", "/api/setup")).json()).toEqual({ needed: true, instance: "this one" });
  });

  it("saves nothing when the storage cannot be opened", async () => {
    open.mockImplementationOnce(() => {
      throw new Error("The folder is read-only");
    });
    expect((await post()).status).toBe(500);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("with a storage from the start", () => {
  beforeEach(() => door.start(LOCAL));

  it("is the app itself, and saves nothing", async () => {
    expect(await (await call("GET", "/api/me")).json()).toEqual({ user: "Alex" });
    expect(await (await call("GET", "/api/setup")).json()).toEqual({ needed: false, instance: "this one" });
    expect((await post()).status).toBe(409);
    expect(setup).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(recover).toHaveBeenCalledOnce();
  });
});
