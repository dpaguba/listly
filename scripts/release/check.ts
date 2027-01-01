// Starts a built zip the way a person would: unpack, open the start file, set up, replace the folder by a
// new version, start again. Uses its own port and a temporary data folder.
//   npm run release:check [-- <zip>]
//   npm run release:check -- --stops-with "<text>"   passes if Listly ends by itself and says this
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import { unpack } from "./archive.js";
import { findPrivateFiles } from "./private-files.js";
import { startCommand } from "./start-file.js";
import { targetFor } from "./target.js";

const START_TIMEOUT = 90_000;
const STOP_TIMEOUT = 20_000;
const ROOT = path.resolve(import.meta.dirname, "../..");
const windows = process.platform === "win32";
const target = targetFor();

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

/** Unpacks the zip into `parent` and marks the app as downloaded, as a browser and the Finder do. */
async function install(zip: string, parent: string): Promise<string> {
  await mkdir(parent, { recursive: true });
  unpack(zip, parent);
  const folder = path.join(parent, "Listly");
  if (process.platform === "darwin") {
    execFileSync("/usr/bin/xattr", ["-rw", "com.apple.quarantine", "0081;00000000;Safari;", path.join(folder, "app")]);
  }
  return folder;
}

function start(folder: string, home: string, port: number) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(LISTLY|NOTION|npm)_/i.test(name)));
  const { command, args, options } = startCommand(path.join(folder, target.startFile));
  const child = spawn(command, args, {
    ...options,
    cwd: home,
    env: { ...env, LISTLY_HOME: home, LISTLY_PORT: String(port), LISTLY_OPEN: "0" },
    detached: !windows,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  let ended = false;
  const end = once(child, "close").then(([code]) => {
    ended = true;
    return code as number | null;
  });

  const origin = `http://127.0.0.1:${port}`;
  const request = (route: string, body?: object) =>
    fetch(origin + route, {
      method: body ? "POST" : "GET",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

  return {
    request,
    output: () => output,
    async untilAnswer(): Promise<void> {
      const deadline = Date.now() + START_TIMEOUT;
      while (Date.now() < deadline) {
        if (ended) throw new Error("Listly ended instead of answering");
        const answered = await request("/").then((response) => response.ok, () => false);
        if (answered) return;
        await wait(250);
      }
      throw new Error("Listly did not answer");
    },
    async untilEnd(timeout: number): Promise<number | null> {
      const code = await Promise.race([end, wait(timeout, "late" as const, { ref: false })]);
      if (code === "late") throw new Error("Listly did not end");
      return code;
    },
    /** Windows has no gentle way to stop another process. */
    async stop(signal: "SIGTERM" | "SIGKILL" = "SIGTERM"): Promise<number | null> {
      if (!ended) {
        if (windows) execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
        else process.kill(-child.pid!, signal);
      }
      return this.untilEnd(STOP_TIMEOUT);
    },
  };
}

async function setupNeeded(listly: ReturnType<typeof start>): Promise<boolean> {
  const response = await listly.request("/api/setup");
  if (!response.ok) throw new Error(`GET /api/setup answered ${response.status}`);
  const { needed } = (await response.json()) as { needed: boolean };
  return needed;
}

async function run(listly: ReturnType<typeof start>, steps: () => Promise<void>): Promise<void> {
  try {
    await steps();
    if (/Warning:/.test(listly.output())) throw new Error("The start window shows a warning");
  } catch (error) {
    throw new Error(`${(error as Error).message}. The start window:\n${listly.output()}`);
  } finally {
    await listly.stop("SIGKILL").catch(() => {});
  }
}

async function stopCleanly(listly: ReturnType<typeof start>, folder: string): Promise<void> {
  const code = await listly.stop();
  if (!windows && code !== 0) throw new Error(`Listly ended with ${code}`);
  const found = findPrivateFiles(await readdir(folder, { recursive: true }));
  if (found.length > 0) throw new Error(`The app folder holds data of the person: ${found.join(", ")}`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "stops-with": { type: "string" } } });
  const { version } = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const zip = path.resolve(ROOT, positionals[0] ?? path.join("release", `Listly-${version}-${target.name}.zip`));
  const work = await mkdtemp(path.join(tmpdir(), "listly-check-"));
  const home = path.join(work, "Daten für d'Or");
  const parent = path.join(work, "Größe d'Or 1");
  const expected = values["stops-with"];
  try {
    await mkdir(home);
    const folder = await install(zip, parent);
    const first = start(folder, home, await freePort());
    if (expected !== undefined) {
      await run(first, async () => {
        await first.untilEnd(START_TIMEOUT);
        if (!first.output().includes(expected)) throw new Error(`Listly did not say "${expected}"`);
      });
      console.log(`The start file works. Listly stopped with: ${expected}`);
      return;
    }

    await run(first, async () => {
      await first.untilAnswer();
      if (!(await setupNeeded(first))) throw new Error("A new installation does not ask for the setup");
      const saved = await first.request("/api/setup", { kind: "local", user: "Check" });
      if (saved.status !== 204) throw new Error(`POST /api/setup answered ${saved.status}`);
      await stopCleanly(first, folder);
    });

    await rm(folder, { recursive: true, maxRetries: 10, retryDelay: 300 });
    const second = start(await install(zip, parent), home, await freePort());
    await run(second, async () => {
      await second.untilAnswer();
      if (await setupNeeded(second)) throw new Error("The settings are gone after the folder was replaced");
      await stopCleanly(second, folder);
    });
    console.log("The zip starts, and a new version finds the settings of the old one.");
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
