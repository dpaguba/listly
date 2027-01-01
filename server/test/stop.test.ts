import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { scripts } = JSON.parse(await readFile(path.join(SERVER, "package.json"), "utf8"));

/** Runs a file the way the npm script runs its own, and sends the signal three times during the first ad.
 * The whole group gets it, as from a terminal. */
async function interrupt(script: string, file: string, stopSignal: NodeJS.Signals) {
  const [command, ...args] = (scripts[script] as string).split(" ");
  args[args.length - 1] = path.join("test", "processes", file);
  const child = spawn(command!, args, { cwd: SERVER, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  let sent = false;
  const press = () => {
    if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid!, stopSignal);
  };
  const read = (chunk: Buffer) => {
    output += chunk;
    if (sent || !output.includes("begin: remove 11")) return;
    sent = true;
    // Once while the process is busy, twice while it waits.
    for (const wait of [0, 700, 900]) setTimeout(press, wait);
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  const [code, signal] = await new Promise<[number | null, string | null]>((resolve) => {
    child.once("close", (...end) => resolve(end));
  });
  return { output, code, signal };
}

// Windows cannot send a signal to another process like this.
it.skipIf(process.platform === "win32").each([
  ["start", "SIGINT", "server.ts", 0, "publisher stopped"],
  ["start", "SIGHUP", "server.ts", 0, "publisher stopped"],
  ["delete:ka", "SIGINT", "delete-ka.ts", 1, "Deleted: 1 of 3."],
] as const)("npm run %s finishes and saves the current ad after three %s", async (script, stopSignal, file, exitCode, last) => {
  const { output, code, signal } = await interrupt(script, file, stopSignal);
  expect(output).toMatch(/begin: remove 11[\s\S]*end: remove 11[\s\S]*saved: ready/);
  expect(output).toContain(last);
  expect(output).not.toContain("remove 22");
  expect(output.match(/is finished first/g)).toHaveLength(1);
  expect({ code, signal }).toEqual({ code: exitCode, signal: null });
});

/** Opens a terminal, runs the rest of its arguments in it and closes it during the first ad. */
const TERMINAL = `
import os, pty, sys
pid, terminal = pty.fork()
if pid == 0: os.execvp(sys.argv[1], sys.argv[1:])
shown = b""
while b"begin: remove 11" not in shown: shown += os.read(terminal, 1024)
os.close(terminal)
print(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
`;

it.skipIf(process.platform === "win32")("ends without an error when its terminal is gone", async () => {
  const args = ["-c", TERMINAL, process.execPath, "--import", "tsx", path.join("test", "processes", "server.ts")];
  const child = spawn("python3", args, { cwd: SERVER, stdio: ["ignore", "pipe", "inherit"] });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  await new Promise((resolve) => child.once("close", resolve));
  expect(output.trim()).toBe("0");
});
