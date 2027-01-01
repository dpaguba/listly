import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Empty values win over a real .env, so that a test never reads one. */
const NOTHING = { NOTION_TOKEN: "", NOTION_DATA_SOURCE_ID: "", LISTLY_USER: "", LISTLY_OPEN: "" };
const COMPLETE = { NOTION_TOKEN: "ntn_fake123", NOTION_DATA_SOURCE_ID: "source", LISTLY_USER: "Alex" };
const TOKEN = /fake123/;

let home: string;
let port: number;
let children: ChildProcess[];
let blocker: Server | undefined;
beforeEach(async () => {
  home = path.join(await mkdtemp(path.join(tmpdir(), "listly-start-")), "Größe d'Or 1");
  children = [];
  port = await freePort();
});
afterEach(async () => {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  blocker?.close();
  blocker = undefined;
  await rm(path.dirname(home), { recursive: true, force: true, maxRetries: 5 });
});

/** Nothing listens there, as the process under test has to take it. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const free = (server.address() as AddressInfo).port;
  await new Promise((resolve) => server.close(resolve));
  return free;
}

/** The real start with a fake Notion and a fake local store. */
function start(env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["--import", "tsx", path.join("test", "processes", "first-start.ts")], {
    cwd: SERVER,
    env: { ...process.env, ...NOTHING, LISTLY_HOME: home, LISTLY_PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const run = { output: "", child, code: new Promise<number | null>((resolve) => child.once("close", resolve)) };
  child.stdout.on("data", (chunk) => (run.output += chunk));
  child.stderr.on("data", (chunk) => (run.output += chunk));
  return run;
}
const running = (run: { output: string }) =>
  vi.waitFor(() => expect(run.output).toContain("Listly is running"), { timeout: 15_000 });

/** Past the block of the network, which knows only servers of this process. */
async function call(method: string, url: string, json?: unknown) {
  const { request } = await import("node:http");
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const sent = request({ host: "127.0.0.1", port, path: url, method, headers: { Origin: `http://127.0.0.1:${port}` } }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode!, body: body && JSON.parse(body) }));
    });
    sent.on("error", reject);
    sent.end(json && JSON.stringify(json));
  });
}
const file = () => path.join(home, "data", "storage.json");

it("starts with the first screen, then works without a restart and after one", async () => {
  let run = start();
  await running(run);
  expect((await call("GET", "/api/me")).status).toBe(503);
  expect((await call("POST", "/api/setup", { kind: "local", user: "Alex" })).status).toBe(204);
  const me = { status: 200, body: { user: "Alex", storage: "local" } };
  expect(await call("GET", "/api/me")).toEqual(me);
  expect((await call("GET", "/api/settings")).body.settings.stop_before_submit).toBe(true);
  expect(JSON.parse(await readFile(file(), "utf8"))).toEqual({ kind: "local", user: "Alex" });
  if (process.platform !== "win32") {
    run.child.kill("SIGINT");
    expect(await run.code).toBe(0);
    expect(run.output).toContain("store closed");
  } else {
    run.child.kill();
    await run.code;
  }

  run = start();
  await running(run);
  expect(await call("GET", "/api/me")).toEqual(me);
});

it("creates one database when two requests come at once, and shows the token nowhere", async () => {
  const run = start();
  await running(run);
  const page = "https://www.notion.so/Listly-0123456789abcdef0123456789abcdef";
  const request = { kind: "notion", user: "Alex", token: "ntn_fake123", page };
  const answers = await Promise.all([call("POST", "/api/setup", request), call("POST", "/api/setup", request)]);
  expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
  expect(run.output.match(/database created/g)).toHaveLength(1);
  expect(JSON.parse(await readFile(file(), "utf8"))).toMatchObject({ kind: "notion", notionToken: "ntn_fake123" });
  if (process.platform !== "win32") expect((await stat(file())).mode & 0o777).toBe(0o600);
  const shown = [run.output, ...answers.map(({ body }) => JSON.stringify(body))];
  for (const url of ["/api/me", "/api/setup", "/api/settings"]) shown.push(JSON.stringify((await call("GET", url)).body));
  expect(shown.join("\n")).not.toMatch(TOKEN);
});

it("saves nothing when Notion refuses the token", async () => {
  const run = start({ FAKE_NOTION: "unauthorized" });
  await running(run);
  const request = { kind: "notion", user: "Alex", token: "ntn_fake123", dataSourceId: "0123456789abcdef0123456789abcdef" };
  const { status, body } = await call("POST", "/api/setup", request);
  expect(status).toBe(400);
  expect(body.error).toContain("does not accept the token");
  expect(await readdir(home).catch(() => [])).toEqual([]);
  expect((await call("GET", "/api/setup")).body).toMatchObject({ needed: true });
});

it("uses a complete .env as before, without a first screen and without a file", async () => {
  const run = start(COMPLETE);
  await running(run);
  expect(run.output).toContain("columns checked");
  expect((await call("GET", "/api/me")).body).toEqual({ user: "Alex", storage: "notion" });
  expect((await call("GET", "/api/setup")).body).toMatchObject({ needed: false });
  expect((await call("GET", "/api/settings")).body.settings.stop_before_submit).toBe(true);
  await expect(stat(file())).rejects.toThrow("ENOENT");
});

it.each([
  ["NOTION_TOKEN", "NOTION_TOKEN is not set"],
  ["LISTLY_USER", "LISTLY_USER is not set"],
])("stops when .env lacks %s", async (name, message) => {
  const run = start({ ...COMPLETE, [name]: "" });
  expect(await run.code).toBe(1);
  expect(run.output).toContain(message);
  expect(run.output).not.toMatch(TOKEN);
});

it("stops before it listens when Notion does not accept the token in .env", async () => {
  const run = start({ ...COMPLETE, FAKE_NOTION: "unauthorized" });
  expect(await run.code).toBe(1);
  expect(run.output).toContain("Check NOTION_TOKEN in .env");
  expect(run.output).not.toContain("Listly is running");
});

it("stops when the local store cannot be opened", async () => {
  const first = start();
  await running(first);
  await call("POST", "/api/setup", { kind: "local", user: "Alex" });
  first.child.kill();
  await first.code;
  const run = start({ FAKE_STORE: "newer" });
  expect(await run.code).toBe(1);
  expect(run.output).toContain("made by a newer Listly");
  expect(run.output).not.toContain("opened http");
});

it("opens the page only when asked to, and a second start opens that of the first", async () => {
  const first = start({ LISTLY_OPEN: "1" });
  await vi.waitFor(() => expect(first.output).toContain(`opened http://127.0.0.1:${port}`), { timeout: 15_000 });
  await call("POST", "/api/setup", { kind: "local", user: "Alex" });

  const second = start({ LISTLY_OPEN: "1" });
  expect(await second.code).toBe(0);
  expect(second.output).toContain(`opened http://127.0.0.1:${port}`);
  expect(second.output).not.toContain("store opened");

  const third = start();
  expect(await third.code).toBe(1);
  expect(third.output).toContain("already in use");
  expect(third.output).not.toMatch(/opened http|store opened/);
  expect((await call("GET", "/api/me")).status).toBe(200);

  const fourth = start({ LISTLY_OPEN: "1", LISTLY_HOME: `${home} of somebody else` });
  expect(await fourth.code).toBe(1);
  expect(fourth.output).toContain("Another Listly is running");
  expect(fourth.output).not.toMatch(/opened http|store opened/);
});

it("does not take another program at the port for Listly", async () => {
  blocker = createServer((_request, response) => response.end('{"error":"something else"}'));
  await new Promise<void>((resolve) => blocker!.listen(port, "127.0.0.1", resolve));
  const run = start({ LISTLY_OPEN: "1" });
  expect(await run.code).toBe(1);
  expect(run.output).toContain("already in use");
  expect(run.output).not.toContain("opened http");
});
